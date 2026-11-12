import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SimWorld } from "./sim-world.js";
import {
  MC32_ERRORS,
  MC32_SAFETY_EVENT_CONTRACT,
  MC32_SESSION_CONTRACT,
  MC32_SIMULATION_CONTRACT,
  MC32_SIMULATION_VERSION,
  validateMc32SimulationRequest,
  type Mc32Action,
  type Mc32Response,
  type Mc32SafetyEvent,
  type Mc32SimulationRequest,
  type Mc32Session,
} from "@omi/marine-data-contract";

type SimulationAction = Mc32Action;
export type SimulationRequest = Mc32SimulationRequest;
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
  private readonly sessions = new Map<string, Mc32Session>();
  private lastNow = 0;

  constructor(
    keys: ReadonlyMap<string, SimulationGrant>,
    start: { latitude: number; longitude: number },
    private readonly now = Date.now,
    private readonly recoveryReady?: () => boolean,
    private readonly health?: () => boolean,
  ) {
    if (
      keys.size === 0 ||
      [...keys].some(
        ([id, grant]) =>
          !id ||
          id.includes("\0") ||
          grant.key.length < 32 ||
          !Number.isSafeInteger(grant.expiresAt) ||
          new Set(grant.actions).size !== grant.actions.length ||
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
    for (const [id, session] of this.sessions)
      if (session.principal === principal) this.sessions.delete(id);
  }

  openSession(
    principal: string,
    payload: string,
    signature: Buffer,
    version: number,
    expectedResponseVersion: number,
  ): { response: Mc32Response; session: Mc32Session | null } {
    const response = this.executeContract(
      principal,
      payload,
      signature,
      "observe",
      version === 1 ? expectedResponseVersion : 0,
    );
    if (!response.ok) return { response, session: null };
    const grant = this.credentials.get(principal)!;
    const now = this.lastNow;
    for (const [id, session] of this.sessions)
      if (session.expiresAt <= now) this.sessions.delete(id);
    if (this.sessions.size >= 4096)
      return {
        response: {
          contract: MC32_SIMULATION_CONTRACT,
          version: MC32_SIMULATION_VERSION,
          action: "observe",
          deviceId: this.deviceId,
          epoch: this.epoch,
          ok: false,
          error: "INVALID_SESSION",
        },
        session: null,
      };
    const session: Mc32Session = {
      contract: MC32_SESSION_CONTRACT,
      version: 1,
      id: randomBytes(32).toString("hex"),
      principal,
      deviceId: this.deviceId,
      epoch: this.epoch,
      expiresAt: Math.min(grant.expiresAt, now + 30_000),
      capabilities: [...grant.actions],
    };
    this.sessions.set(session.id, {
      ...session,
      capabilities: [...session.capabilities],
    });
    return { response, session };
  }

  executeSafetyContract(
    principal: string,
    payload: string,
    signature: Buffer,
    action: "safety-stop" | "reset",
    expectedResponseVersion: number,
    sessionId?: string,
  ): { response: Mc32Response; event: Mc32SafetyEvent | null } {
    if (action !== "safety-stop" && action !== "reset")
      throw new Error("Unsupported safety action");
    const response = this.executeContract(
      principal,
      payload,
      signature,
      action,
      expectedResponseVersion,
      sessionId,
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
    sessionId?: string,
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
    const raw = this.execute(principal, payload, signature, sessionId);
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

  execute(
    principal: string,
    payload: string,
    signature: Buffer,
    sessionId?: string,
  ): string {
    const grant = this.credentials.get(principal);
    const now = this.now();
    if (
      !grant ||
      !Number.isSafeInteger(now) ||
      now < this.lastNow ||
      grant.expiresAt <= now ||
      typeof payload !== "string" ||
      !Buffer.isBuffer(signature) ||
      (sessionId !== undefined &&
        (typeof sessionId !== "string" || !/^[a-f0-9]{64}$/.test(sessionId))) ||
      payload.length > 4096
    )
      return "UNAUTHENTICATED";
    this.lastNow = now;
    const mac = createHmac("sha256", grant.key)
      .update(principal)
      .update("\0")
      .update(payload);
    if (typeof sessionId === "string") mac.update("\0").update(sessionId);
    const expected = mac.digest();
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
    const validation = validateMc32SimulationRequest(command, {
      deviceId: this.deviceId,
      epoch: this.epoch,
      actions: grant.actions,
      now,
    });
    if (validation) return validation;
    const validated = command as SimulationRequest;
    if (validated.action !== "observe") {
      const session =
        typeof sessionId === "string"
          ? this.sessions.get(sessionId)
          : undefined;
      if (
        !session ||
        session.principal !== principal ||
        session.expiresAt <= now ||
        session.deviceId !== this.deviceId ||
        session.epoch !== this.epoch ||
        !session.capabilities.includes(validated.action)
      )
        return "INVALID_SESSION";
    }
    for (const [nonce, expires] of this.used)
      if (expires < now) this.used.delete(nonce);
    const nonceKey = `${principal}\0${validated.nonce}`;
    if (this.used.has(nonceKey)) return "REPLAY";
    this.used.set(nonceKey, validated.issuedAt + 30_000);
    let healthy = false;
    try {
      healthy = this.health?.() === true;
    } catch {
      healthy = false;
    }
    if (!healthy) {
      this.world.setDriveEnabled(false);
      this.world.setEmergencyStop(true);
      this.world.stop();
    }
    if (validated.action === "configure" && this.world.isEmergencyStop())
      return "SAFETY_STOP_ACTIVE";
    if (validated.action === "reset" && this.world.isEmergencyStop()) {
      try {
        if (!healthy || this.recoveryReady?.() !== true)
          return "SAFETY_RECOVERY_DENIED";
      } catch {
        return "SAFETY_RECOVERY_DENIED";
      }
    }
    if (validated.action === "observe")
      return JSON.stringify({
        version: 1,
        deviceId: this.deviceId,
        epoch: this.epoch,
        capabilities: grant.actions,
        state: this.world.getState(),
        emergencyStop: this.world.isEmergencyStop(),
      });
    if (validated.action === "safety-stop") {
      this.world.setDriveEnabled(false);
      this.world.setEmergencyStop(true);
      this.world.stop();
    } else if (validated.action === "stop") this.world.stop();
    else if (validated.action === "configure")
      this.world.reset({
        origin: {
          latitude: validated.latitude,
          longitude: validated.longitude,
        },
        cruiseSpeedKt: validated.cruiseSpeedKt,
        trueWindDirDeg: validated.trueWindDirDeg,
        trueWindSpeedKt: validated.trueWindSpeedKt,
      });
    else
      this.world.reset({
        origin: {
          latitude: validated.latitude,
          longitude: validated.longitude,
        },
      });
    return "OK";
  }
}
