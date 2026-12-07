import { strict as assert } from "node:assert";
import { createHmac, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  MC32_SIMULATION_VERSION,
  validateMc32Response,
  validateMc32Session,
} from "@omi/marine-data-contract";
import { AuthenticatedSimulation } from "../marine-autopilot-engine/src/sim/authenticated-simulation.js";

test("versioned command sessions bind authenticated commands and preserve state on rejection", () => {
  let now = 1_000_000;
  const key = randomBytes(32);
  const otherKey = randomBytes(32);
  const sim = new AuthenticatedSimulation(
    new Map([
      [
        "operator",
        { key, actions: ["observe", "configure"], expiresAt: now + 60_000 },
      ],
      [
        "other",
        {
          key: otherKey,
          actions: ["observe", "configure"],
          expiresAt: now + 60_000,
        },
      ],
    ]),
    { latitude: 0, longitude: 0 },
    () => now,
    undefined,
    () => true,
  );
  let nonce = 0;
  const payload = (action: "observe" | "configure", latitude = 1) =>
    JSON.stringify({
      version: 1,
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      scope: "isolated-simulator",
      issuedAt: now,
      nonce: (++nonce).toString(16).padStart(32, "0"),
      latitude,
      longitude: 2,
      action,
      ...(action === "configure"
        ? { cruiseSpeedKt: 4, trueWindDirDeg: 20, trueWindSpeedKt: 10 }
        : {}),
    });
  const sign = (
    body: string,
    sessionId?: string,
    principal = "operator",
    secret = key,
  ) => {
    const hmac = createHmac("sha256", secret)
      .update(principal)
      .update("\0")
      .update(body);
    return (
      sessionId === undefined ? hmac : hmac.update("\0").update(sessionId)
    ).digest();
  };
  const open = (version = 1) => {
    const body = payload("observe");
    return sim.openSession(
      "operator",
      body,
      sign(body),
      version,
      MC32_SIMULATION_VERSION,
    );
  };
  const position = () => {
    const body = payload("observe");
    const response = sim.executeContract(
      "operator",
      body,
      sign(body),
      "observe",
      MC32_SIMULATION_VERSION,
    );
    assert.equal(response.ok, true);
    if (!response.ok || !response.result) throw new Error("observation failed");
    return response.result.position;
  };
  const command = (
    body: string,
    sessionId: string,
    signature = sign(body, sessionId),
    principal = "operator",
  ) =>
    sim.executeContract(
      principal,
      body,
      signature,
      "configure",
      MC32_SIMULATION_VERSION,
      sessionId,
    );

  assert.equal(open(99).session, null);
  const incompatible = payload("observe");
  assert.equal(
    sim.openSession("operator", incompatible, sign(incompatible), 1, 2).session,
    null,
  );
  const session = open().session;
  assert.ok(session);
  assert.equal(session.version, 1);
  assert.equal(session.principal, "operator");
  assert.equal(session.deviceId, sim.deviceId);
  assert.equal(session.epoch, sim.epoch);
  const before = position();
  const valid = payload("configure", 7);
  assert.equal(command(valid, "0".repeat(64)).ok, false);
  assert.equal(
    command(valid, session.id, sign(valid, "0".repeat(64))).ok,
    false,
  );
  assert.equal(command(valid, session.id, randomBytes(32)).ok, false);
  assert.equal(
    command(
      valid,
      session.id,
      sign(valid, session.id, "other", otherKey),
      "other",
    ).ok,
    false,
  );
  assert.deepEqual(position(), before);
  assert.equal(command(valid, session.id).ok, true);
  assert.equal(position().latitude, 7);
  assert.equal(command(valid, session.id).ok, false);
  assert.equal(position().latitude, 7);

  const expired = open().session;
  assert.ok(expired);
  now = expired.expiresAt;
  const expiredCommand = payload("configure", 8);
  assert.equal(command(expiredCommand, expired.id).ok, false);
  assert.equal(position().latitude, 7);
  const restored = open().session;
  assert.ok(restored);
  assert.equal(command(expiredCommand, restored.id).ok, true);
  assert.equal(position().latitude, 8);
  sim.revoke("operator");
  const revoked = payload("configure", 9);
  assert.equal(command(revoked, restored.id).ok, false);
  const otherObservation = payload("observe");
  const afterRevocation = sim.executeContract(
    "other",
    otherObservation,
    sign(otherObservation, undefined, "other", otherKey),
    "observe",
    MC32_SIMULATION_VERSION,
  );
  assert.equal(afterRevocation.ok, true);
  if (!afterRevocation.ok || !afterRevocation.result)
    throw new Error("observation failed");
  assert.equal(afterRevocation.result.position.latitude, 8);
});

test("client rejects altered session claims before dispatch", async () => {
  const root = process.env.MC32_EMBARCARTE_PATH;
  assert.ok(root);
  const { createSimulationClient } = await import(
    pathToFileURL(resolve(root, "scripts/mc32-simulation-client.mjs")).href
  );
  const now = 1_000_000;
  const key = randomBytes(32);
  const sim = new AuthenticatedSimulation(
    new Map([
      [
        "operator",
        { key, actions: ["observe", "configure"], expiresAt: now + 60_000 },
      ],
    ]),
    { latitude: 0, longitude: 0 },
    () => now,
    undefined,
    () => true,
  );
  let sequence = 0;
  const request = (action: string) => {
    const body = JSON.stringify({
      version: 1,
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      scope: "isolated-simulator",
      issuedAt: now,
      nonce: (++sequence).toString(16).padStart(32, "0"),
      latitude: 1,
      longitude: 2,
      action,
    });
    return {
      body,
      signature: createHmac("sha256", key)
        .update("operator\0")
        .update(body)
        .digest(),
    };
  };
  for (const defect of [
    { version: 2 },
    { principal: "other" },
    { capabilities: ["observe", "safety-stop"] },
  ]) {
    let dispatches = 0;
    const client = createSimulationClient({
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      allowedCapabilities: ["observe", "configure"],
      responseVersion: MC32_SIMULATION_VERSION,
      now: () => now,
      validateResponse: validateMc32Response,
      validateSession: validateMc32Session,
      execute: (...args: Parameters<typeof sim.executeContract>) => {
        dispatches++;
        return sim.executeContract(...args);
      },
      openSession: (...args: Parameters<typeof sim.openSession>) => {
        const opened = sim.openSession(...args);
        return { ...opened, session: { ...opened.session, ...defect } };
      },
    });
    const observe = request("observe");
    assert.throws(
      () => client.request("operator", observe.body, observe.signature),
      /INVALID_SESSION/,
    );
    assert.equal(client.sessionId(), null);
    const configure = request("configure");
    assert.throws(
      () => client.request("operator", configure.body, configure.signature),
      /CONTRACT_NOT_NEGOTIATED/,
    );
    assert.equal(dispatches, 0);
  }
});
