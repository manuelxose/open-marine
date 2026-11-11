import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SimWorld } from "./sim-world.js";
import {
  MC32_ERRORS,
  MC32_SAFETY_EVENT_CONTRACT,
  MC32_SIMULATION_CONTRACT,
  MC32_SIMULATION_VERSION,
  type Mc32Action,
  type Mc32Response,
  type Mc32SafetyEvent,
} from "@omi/marine-data-contract";

type SimulationAction =
  "stop" | "reset" | "safety-stop" | "observe" | "configure";
type RequestBase = {
  version: 1;
  deviceId: string;
  epoch: string;
  scope: "isolated-simulator";
  issuedAt: number;
  nonce: string;
  latitude: number;
  longitude: number;
};
export type SimulationRequest = RequestBase &
  (
    | { action: Exclude<SimulationAction, "configure"> }
    | {
        action: "configure";
        cruiseSpeedKt: number;
        trueWindDirDeg: number;
        trueWindSpeedKt: number;
      }
  );
type SimulationGrant = {
  key: Buffer;
  actions: readonly SimulationAction[];
  expiresAt: number;
};

/** Isolated bench only: no transport, actuator or production identity provisioning. */
export class AuthenticatedSimulation {
  readonly epoch = randomBytes(32).toString("hex");
  readonly deviceId = randomBytes(32).toString("hex");
  private readonly world: SimWorld;
  private readonly credentials: Map<string, SimulationGrant>;
  private readonly used = new Map<string, number>();
  private lastNow = 0;

  constructor(
    keys: ReadonlyMap<string, SimulationGrant>,
    start: { latitude: number; longitude: number },
    private readonly now = Date.now,
    private readonly recoveryReady?: () => boolean,
  ) {
    if (
      keys.size === 0 ||
      [...keys].some(
        ([id, grant]) =>
          !id ||
          id.includes("\0") ||
          grant.key.length < 32 ||
          !Number.isSafeInteger(grant.expiresAt) ||
          grant.actions.some(
            (action) =>
              action !== "stop" &&
              action !== "reset" &&
              action !== "safety-stop" &&
              action !== "observe" &&
              action !== "configure",
          ),
      ) ||
      new Set([...keys.values()].map((grant) => grant.key.toString("hex")))
        .size !== keys.size
    )
      throw new Error("Invalid simulation credentials");
    this.credentials = new Map(
      [...keys].map(([id, grant]) => [
        id,
        {
          key: Buffer.from(grant.key),
          actions: [...grant.actions],
          expiresAt: grant.expiresAt,
        },
      ]),
    );
    this.world = new SimWorld({
      startLat: start.latitude,
      startLon: start.longitude,
    });
  }

  revoke(principal: string): void {
    this.credentials.delete(principal);
  }

  executeSafetyContract(
    principal: string,
    payload: string,
    signature: Buffer,
    action: "safety-stop" | "reset",
    expectedResponseVersion: number,
  ): { response: Mc32Response; event: Mc32SafetyEvent | null } {
    if (action !== "safety-stop" && action !== "reset")
      throw new Error("Unsupported safety action");
    const response = this.executeContract(
      principal,
      payload,
      signature,
      action,
      expectedResponseVersion,
    );
    if (!response.ok) return { response, event: null };
    const request = JSON.parse(payload) as SimulationRequest;
    return {
      response,
      event: {
        contract: MC32_SAFETY_EVENT_CONTRACT,
        version: 1,
        deviceId: this.deviceId,
        epoch: this.epoch,
        requestNonce: request.nonce,
        action,
        simulatedStop: this.world.isEmergencyStop(),
      },
    };
  }

  executeContract(
    principal: string,
    payload: string,
    signature: Buffer,
    action: Mc32Action,
    expectedResponseVersion: number,
  ): Mc32Response {
    const base = {
      contract: MC32_SIMULATION_CONTRACT,
      version: MC32_SIMULATION_VERSION,
      action,
      deviceId: this.deviceId,
      epoch: this.epoch,
    } as const;
    if (expectedResponseVersion !== MC32_SIMULATION_VERSION)
      return { ...base, ok: false, error: "INCOMPATIBLE_RESPONSE_VERSION" };
    let request: { action?: unknown };
    try {
      if (typeof payload !== "string" || payload.length > 4096)
        throw new Error();
      request = JSON.parse(payload) as { action?: unknown };
    } catch {
      return { ...base, ok: false, error: "INVALID_PAYLOAD" };
    }
    if (!request || request.action !== action)
      return { ...base, ok: false, error: "INVALID_PAYLOAD" };
    const raw = this.execute(principal, payload, signature);
    if (MC32_ERRORS.includes(raw as (typeof MC32_ERRORS)[number]))
      return { ...base, ok: false, error: raw as (typeof MC32_ERRORS)[number] };
    if (raw === "OK") return { ...base, ok: true, result: null };
    const observation = JSON.parse(raw) as {
      capabilities: Mc32Action[];
      emergencyStop: boolean;
      state: { lat: number; lon: number };
    };
    return {
      ...base,
      ok: true,
      result: {
        capabilities: observation.capabilities,
        emergencyStop: observation.emergencyStop,
        position: {
          latitude: observation.state.lat,
          longitude: observation.state.lon,
        },
      },
    };
  }

  execute(principal: string, payload: string, signature: Buffer): string {
    const grant = this.credentials.get(principal);
    const now = this.now();
    if (
      !grant ||
      !Number.isSafeInteger(now) ||
      now < this.lastNow ||
      grant.expiresAt <= now ||
      typeof payload !== "string" ||
      !Buffer.isBuffer(signature) ||
      payload.length > 4096
    )
      return "UNAUTHENTICATED";
    this.lastNow = now;
    const expected = createHmac("sha256", grant.key)
      .update(principal)
      .update("\0")
      .update(payload)
      .digest();
    if (
      signature.length !== expected.length ||
      !timingSafeEqual(signature, expected)
    )
      return "UNAUTHENTICATED";
    let command: Record<string, unknown>;
    try {
      command = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      return "INVALID_PAYLOAD";
    }
    if (!command || typeof command !== "object" || Array.isArray(command))
      return "INVALID_PAYLOAD";
    if (
      Object.keys(command).sort().join(",") !==
      (command.action === "configure"
        ? "action,cruiseSpeedKt,deviceId,epoch,issuedAt,latitude,longitude,nonce,scope,trueWindDirDeg,trueWindSpeedKt,version"
        : "action,deviceId,epoch,issuedAt,latitude,longitude,nonce,scope,version")
    )
      return "INVALID_PAYLOAD";
    if (
      command.version !== 1 ||
      command.epoch !== this.epoch ||
      command.deviceId !== this.deviceId ||
      command.scope !== "isolated-simulator" ||
      (command.action !== "stop" &&
        command.action !== "reset" &&
        command.action !== "safety-stop" &&
        command.action !== "observe" &&
        command.action !== "configure") ||
      !grant.actions.includes(command.action)
    )
      return "FORBIDDEN";
    if (
      !Number.isSafeInteger(now) ||
      !Number.isSafeInteger(command.issuedAt) ||
      typeof command.issuedAt !== "number" ||
      Math.abs(now - command.issuedAt) > 30_000 ||
      typeof command.nonce !== "string" ||
      !/^[a-f0-9]{32}$/.test(command.nonce)
    )
      return "STALE_OR_INVALID";
    if (
      typeof command.latitude !== "number" ||
      !Number.isFinite(command.latitude) ||
      Math.abs(command.latitude) > 90 ||
      typeof command.longitude !== "number" ||
      !Number.isFinite(command.longitude) ||
      Math.abs(command.longitude) > 180
    )
      return "INVALID_PAYLOAD";
    if (
      command.action === "configure" &&
      (typeof command.cruiseSpeedKt !== "number" ||
        !Number.isFinite(command.cruiseSpeedKt) ||
        command.cruiseSpeedKt < 0 ||
        command.cruiseSpeedKt > 30 ||
        typeof command.trueWindDirDeg !== "number" ||
        !Number.isFinite(command.trueWindDirDeg) ||
        command.trueWindDirDeg < 0 ||
        command.trueWindDirDeg >= 360 ||
        typeof command.trueWindSpeedKt !== "number" ||
        !Number.isFinite(command.trueWindSpeedKt) ||
        command.trueWindSpeedKt < 0 ||
        command.trueWindSpeedKt > 100)
    )
      return "INVALID_PAYLOAD";
    for (const [nonce, expires] of this.used)
      if (expires < now) this.used.delete(nonce);
    const nonceKey = `${principal}\0${command.nonce}`;
    if (this.used.has(nonceKey)) return "REPLAY";
    this.used.set(nonceKey, command.issuedAt + 30_000);
    if (command.action === "configure" && this.world.isEmergencyStop())
      return "SAFETY_STOP_ACTIVE";
    if (command.action === "reset" && this.world.isEmergencyStop()) {
      try {
        if (this.recoveryReady?.() !== true) return "SAFETY_RECOVERY_DENIED";
      } catch {
        return "SAFETY_RECOVERY_DENIED";
      }
    }
    if (command.action === "observe")
      return JSON.stringify({
        version: 1,
        deviceId: this.deviceId,
        epoch: this.epoch,
        capabilities: grant.actions,
        state: this.world.getState(),
        emergencyStop: this.world.isEmergencyStop(),
      });
    if (command.action === "safety-stop") {
      this.world.setDriveEnabled(false);
      this.world.setEmergencyStop(true);
      this.world.stop();
    } else if (command.action === "stop") this.world.stop();
    else if (command.action === "configure")
      this.world.reset({
        origin: { latitude: command.latitude, longitude: command.longitude },
        cruiseSpeedKt: command.cruiseSpeedKt as number,
        trueWindDirDeg: command.trueWindDirDeg as number,
        trueWindSpeedKt: command.trueWindSpeedKt as number,
      });
    else
      this.world.reset({
        origin: { latitude: command.latitude, longitude: command.longitude },
      });
    return "OK";
  }
}
