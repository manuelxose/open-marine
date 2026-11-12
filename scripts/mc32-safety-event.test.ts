import { strict as assert } from "node:assert";
import { createHmac, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  MC32_SIMULATION_VERSION,
  validateMc32Response,
  validateMc32SafetyEvent,
  validateMc32Session,
} from "@omi/marine-data-contract";
import { AuthenticatedSimulation } from "../marine-autopilot-engine/src/sim/authenticated-simulation.js";

test("authenticated simulated safety events update the application and reject mutations", async () => {
  const root = process.env.MC32_EMBARCARTE_PATH;
  assert.ok(root);
  const { createSimulationClient } = await import(
    pathToFileURL(resolve(root, "scripts/mc32-simulation-client.mjs")).href
  );
  const now = 1000000;
  let recoveryReady = true;
  let simulatedHealthy = true;
  const key = randomBytes(32);
  const sim = new AuthenticatedSimulation(
    new Map([
      [
        "operator",
        {
          key,
          actions: ["observe", "safety-stop", "reset", "configure"],
          expiresAt: now + 10000,
        },
      ],
    ]),
    { latitude: 0, longitude: 0 },
    () => now,
    () => recoveryReady,
    () => simulatedHealthy,
  );
  const makeClient = (executeSafety = sim.executeSafetyContract.bind(sim)) =>
    createSimulationClient({
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      allowedCapabilities: ["observe", "safety-stop", "reset", "configure"],
      responseVersion: MC32_SIMULATION_VERSION,
      execute: sim.executeContract.bind(sim),
      openSession: sim.openSession.bind(sim),
      validateSession: validateMc32Session,
      now: () => now,
      validateResponse: validateMc32Response,
      executeSafety,
      validateSafetyEvent: validateMc32SafetyEvent,
    });
  const client = makeClient();
  let sequence = 0;
  const signed = (action: string, extra = {}, target = client) => {
    const body = JSON.stringify({
      version: 1,
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      scope: "isolated-simulator",
      issuedAt: now,
      nonce: (++sequence).toString(16).padStart(32, "0"),
      latitude: 0,
      longitude: 0,
      action,
      ...extra,
    });
    const mac = createHmac("sha256", key).update("operator\0").update(body);
    if (action !== "observe" && target.sessionId())
      mac.update("\0").update(target.sessionId());
    return {
      body,
      signature: mac.digest(),
    };
  };
  const observe = (target = client) => {
    const r = signed("observe");
    return target.request("operator", r.body, r.signature);
  };
  const safety = (action: string, target = client) => {
    const r = signed(action, {}, target);
    return target.requestSafety("operator", r.body, r.signature);
  };
  let initial = signed("safety-stop");
  assert.throws(
    () => client.requestSafety("operator", initial.body, initial.signature),
    /CONTRACT_NOT_NEGOTIATED/,
  );
  assert.equal(observe().ok, true);
  assert.equal(client.safetyState(), false);
  for (const unsupported of [1, undefined]) {
    const refusal = sim.executeSafetyContract(
      "operator",
      initial.body,
      initial.signature,
      "safety-stop",
      unsupported as number,
    );
    assert.equal(refusal.response.ok, false);
    if (!refusal.response.ok)
      assert.equal(refusal.response.error, "INCOMPATIBLE_RESPONSE_VERSION");
    assert.equal(refusal.event, null);
    assert.equal(observe().result.emergencyStop, false);
  }
  initial = signed("safety-stop");
  const stop = client.requestSafety(
    "operator",
    initial.body,
    initial.signature,
  );
  assert.equal(stop.event.simulatedStop, true);
  assert.equal(client.safetyState(), true);
  const config = signed("configure", {
    cruiseSpeedKt: 1,
    trueWindDirDeg: 1,
    trueWindSpeedKt: 1,
  });
  assert.equal(
    client.request("operator", config.body, config.signature).error,
    "SAFETY_STOP_ACTIVE",
  );
  const replay = client.requestSafety(
    "operator",
    initial.body,
    initial.signature,
  );
  assert.equal(replay.response.error, "REPLAY");
  assert.equal(replay.event, null);
  assert.equal(client.safetyState(), true);
  recoveryReady = false;
  const refused = safety("reset");
  assert.equal(refused.response.version, MC32_SIMULATION_VERSION);
  assert.equal(refused.response.error, "SAFETY_RECOVERY_DENIED");
  assert.equal(refused.event, null);
  assert.equal(client.safetyState(), true);
  assert.equal(observe().result.emergencyStop, true);
  recoveryReady = true;
  assert.equal(safety("reset").event.simulatedStop, false);
  assert.equal(client.safetyState(), false);
  const reSignedConfig = createHmac("sha256", key)
    .update("operator\0")
    .update(config.body)
    .update("\0")
    .update(client.sessionId())
    .digest();
  assert.equal(
    client.request("operator", config.body, reSignedConfig).error,
    "REPLAY",
  );
  const freshConfig = signed("configure", {
    cruiseSpeedKt: 1,
    trueWindDirDeg: 1,
    trueWindSpeedKt: 1,
  });
  assert.equal(
    client.request("operator", freshConfig.body, freshConfig.signature).ok,
    true,
  );
  simulatedHealthy = false;
  const faultedConfig = signed("configure", {
    cruiseSpeedKt: 1,
    trueWindDirDeg: 1,
    trueWindSpeedKt: 1,
  });
  assert.equal(
    client.request("operator", faultedConfig.body, faultedConfig.signature)
      .error,
    "SAFETY_STOP_ACTIVE",
  );
  assert.equal(client.safetyState(), true);
  assert.equal(safety("reset").response.error, "SAFETY_RECOVERY_DENIED");
  simulatedHealthy = true;
  assert.equal(safety("reset").event.simulatedStop, false);
  const secondClient = makeClient();
  assert.equal(observe(secondClient).result.emergencyStop, false);
  assert.equal(safety("safety-stop").event.simulatedStop, true);
  const staleConfig = signed(
    "configure",
    {
      cruiseSpeedKt: 1,
      trueWindDirDeg: 1,
      trueWindSpeedKt: 1,
    },
    secondClient,
  );
  assert.equal(
    secondClient.request("operator", staleConfig.body, staleConfig.signature)
      .error,
    "SAFETY_STOP_ACTIVE",
  );
  assert.equal(secondClient.safetyState(), true);
  assert.equal(safety("reset").event.simulatedStop, false);
  const unauthorized = signed("safety-stop");
  const originalSession = client.sessionId();
  const invalidSignature = randomBytes(32);
  const rejectedSignature = sim.executeSafetyContract(
    "operator",
    unauthorized.body,
    invalidSignature,
    "safety-stop",
    MC32_SIMULATION_VERSION,
    client.sessionId(),
  );
  assert.equal(rejectedSignature.response.ok, false);
  if (!rejectedSignature.response.ok)
    assert.equal(rejectedSignature.response.error, "UNAUTHENTICATED");
  assert.equal(rejectedSignature.event, null);
  assert.ok(!JSON.stringify(rejectedSignature).includes(key.toString("hex")));
  assert.ok(
    !JSON.stringify(rejectedSignature).includes(
      invalidSignature.toString("hex"),
    ),
  );
  const denied = sim.executeSafetyContract(
    "unknown",
    unauthorized.body,
    unauthorized.signature,
    "safety-stop",
    MC32_SIMULATION_VERSION,
    client.sessionId(),
  );
  assert.equal(denied.response.ok, false);
  assert.equal(denied.event, null);
  assert.throws(
    () =>
      sim.executeSafetyContract(
        "operator",
        unauthorized.body,
        unauthorized.signature,
        "configure" as never,
        MC32_SIMULATION_VERSION,
      ),
    /Unsupported safety action/,
  );
  assert.equal(observe(client).result.emergencyStop, false);
  const restored = sim.executeSafetyContract(
    "operator",
    unauthorized.body,
    unauthorized.signature,
    "safety-stop",
    MC32_SIMULATION_VERSION,
    originalSession,
  );
  assert.equal(restored.event?.simulatedStop, true);
  assert.equal(safety("reset").event.simulatedStop, false);
  const interrupted = makeClient(
    (...args: Parameters<typeof sim.executeSafetyContract>) => {
      sim.executeSafetyContract(...args);
      throw new Error("response lost");
    },
  );
  observe(interrupted);
  assert.throws(() => safety("safety-stop", interrupted), /response lost/);
  assert.equal(interrupted.safetyState(), null);
  assert.equal(observe(client).result.emergencyStop, true);
  assert.equal(safety("reset").event.simulatedStop, false);
  for (const defect of [
    { version: 2 },
    { deviceId: "wrong" },
    { epoch: "wrong" },
    { requestNonce: "0".repeat(32) },
    { simulatedStop: false },
    { extra: true },
  ]) {
    const corrupt = makeClient(
      (...args: Parameters<typeof sim.executeSafetyContract>) => {
        const result = sim.executeSafetyContract(...args);
        return { ...result, event: { ...result.event, ...defect } };
      },
    );
    observe(corrupt);
    assert.throws(() => safety("safety-stop", corrupt), /INVALID_RESPONSE/);
    assert.equal(corrupt.safetyState(), null);
    observe(client);
    assert.equal(safety("reset").event.simulatedStop, false);
  }
  const limitedKey = randomBytes(32);
  const limited = new AuthenticatedSimulation(
    new Map([
      [
        "limited",
        {
          key: limitedKey,
          actions: ["observe", "safety-stop"],
          expiresAt: now + 10000,
        },
      ],
    ]),
    { latitude: 0, longitude: 0 },
    () => now,
    undefined,
    () => true,
  );
  const limitedObservation = JSON.stringify({
    version: 1,
    deviceId: limited.deviceId,
    epoch: limited.epoch,
    scope: "isolated-simulator",
    issuedAt: now,
    nonce: (++sequence).toString(16).padStart(32, "0"),
    latitude: 0,
    longitude: 0,
    action: "observe",
  });
  const opened = limited.openSession(
    "limited",
    limitedObservation,
    createHmac("sha256", limitedKey)
      .update("limited\0")
      .update(limitedObservation)
      .digest(),
    1,
    MC32_SIMULATION_VERSION,
  );
  assert.ok(opened.session);
  const limitedCommand = (action: "safety-stop" | "reset") => {
    const body = JSON.stringify({
      version: 1,
      deviceId: limited.deviceId,
      epoch: limited.epoch,
      scope: "isolated-simulator",
      issuedAt: now,
      nonce: (++sequence).toString(16).padStart(32, "0"),
      latitude: 0,
      longitude: 0,
      action,
    });
    return limited.executeSafetyContract(
      "limited",
      body,
      createHmac("sha256", limitedKey)
        .update("limited\0")
        .update(body)
        .update("\0")
        .update(opened.session.id)
        .digest(),
      action,
      MC32_SIMULATION_VERSION,
      opened.session.id,
    );
  };
  assert.equal(limitedCommand("safety-stop").event?.simulatedStop, true);
  const refusal = limitedCommand("reset");
  assert.equal(refusal.response.ok, false);
  if (!refusal.response.ok) assert.equal(refusal.response.error, "FORBIDDEN");
  assert.equal(refusal.event, null);
  assert.equal(limitedCommand("safety-stop").event?.simulatedStop, true);
});
