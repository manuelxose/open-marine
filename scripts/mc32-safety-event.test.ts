import { strict as assert } from "node:assert";
import { createHmac, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  validateMc32Response,
  validateMc32SafetyEvent,
} from "@omi/marine-data-contract";
import { AuthenticatedSimulation } from "../marine-autopilot-engine/src/sim/authenticated-simulation.js";

test("authenticated simulated safety events update the application and reject mutations", async () => {
  const root = process.env.MC32_EMBARCARTE_PATH;
  assert.ok(root);
  const { createSimulationClient } = await import(
    pathToFileURL(resolve(root, "scripts/mc32-simulation-client.mjs")).href
  );
  const now = 1000000;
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
  );
  const makeClient = (executeSafety = sim.executeSafetyContract.bind(sim)) =>
    createSimulationClient({
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      allowedCapabilities: ["observe", "safety-stop", "reset", "configure"],
      execute: sim.executeContract.bind(sim),
      validateResponse: validateMc32Response,
      executeSafety,
      validateSafetyEvent: validateMc32SafetyEvent,
    });
  const client = makeClient();
  let sequence = 0;
  const signed = (action: string, extra = {}) => {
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
    return {
      body,
      signature: createHmac("sha256", key)
        .update("operator\0")
        .update(body)
        .digest(),
    };
  };
  const observe = (target = client) => {
    const r = signed("observe");
    return target.request("operator", r.body, r.signature);
  };
  const safety = (action: string, target = client) => {
    const r = signed(action);
    return target.requestSafety("operator", r.body, r.signature);
  };
  const initial = signed("safety-stop");
  assert.throws(
    () => client.requestSafety("operator", initial.body, initial.signature),
    /CONTRACT_NOT_NEGOTIATED/,
  );
  assert.equal(observe().ok, true);
  assert.equal(client.safetyState(), false);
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
  assert.equal(safety("reset").event.simulatedStop, false);
  assert.equal(client.safetyState(), false);
  assert.equal(safety("safety-stop").event.simulatedStop, true);
  assert.equal(safety("reset").event.simulatedStop, false);
  const unauthorized = signed("safety-stop");
  const denied = sim.executeSafetyContract(
    "unknown",
    unauthorized.body,
    unauthorized.signature,
    "safety-stop",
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
      ),
    /Unsupported safety action/,
  );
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
  );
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
        .digest(),
      action,
    );
  };
  assert.equal(limitedCommand("safety-stop").event?.simulatedStop, true);
  const refusal = limitedCommand("reset");
  assert.equal(refusal.response.ok, false);
  if (!refusal.response.ok) assert.equal(refusal.response.error, "FORBIDDEN");
  assert.equal(refusal.event, null);
  assert.equal(limitedCommand("safety-stop").event?.simulatedStop, true);
});
