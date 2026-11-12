import { strict as assert } from "node:assert";
import { createHmac, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  MC32_SIMULATION_VERSION,
  validateMc32Response,
} from "@omi/marine-data-contract";
import { AuthenticatedSimulation } from "../marine-autopilot-engine/src/sim/authenticated-simulation.js";

test("application consumes authenticated simulator responses and rejects incompatible mutations", async () => {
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
        {
          key,
          actions: ["observe", "configure", "stop", "reset", "safety-stop"],
          expiresAt: now + 60_000,
        },
      ],
    ]),
    { latitude: 0, longitude: 0 },
    () => now,
    () => true,
    () => true,
  );
  const execute = sim.executeContract.bind(sim);
  const allowedCapabilities = [
    "observe",
    "configure",
    "stop",
    "reset",
    "safety-stop",
  ];
  const client = createSimulationClient({
    deviceId: sim.deviceId,
    epoch: sim.epoch,
    allowedCapabilities,
    responseVersion: MC32_SIMULATION_VERSION,
    execute,
    validateResponse: validateMc32Response,
  });
  let nonce = 0;
  function request(action: string, extra = {}) {
    const body = JSON.stringify({
      version: 1,
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      scope: "isolated-simulator",
      issuedAt: now,
      nonce: (++nonce).toString(16).padStart(32, "0"),
      latitude: 1,
      longitude: 2,
      action,
      ...extra,
    });
    const signature = createHmac("sha256", key)
      .update("operator\0")
      .update(body)
      .digest();
    return { body, signature };
  }
  const send = (action: string, extra = {}) => {
    const { body, signature } = request(action, extra);
    return client.request("operator", body, signature);
  };
  const early = request("stop");
  assert.throws(
    () => client.request("operator", early.body, early.signature),
    /CONTRACT_NOT_NEGOTIATED/,
  );
  assert.equal(send("observe").result.emergencyStop, false);
  assert.throws(
    () => client.request("other", early.body, early.signature),
    /CONTRACT_NOT_NEGOTIATED/,
  );
  assert.equal(
    client.request("operator", early.body, early.signature).ok,
    true,
  );
  assert.deepEqual(send("observe").result.capabilities, [
    "observe",
    "configure",
    "stop",
    "reset",
    "safety-stop",
  ]);
  const incompatibleConfig = request("configure", {
    cruiseSpeedKt: 4,
    trueWindDirDeg: 20,
    trueWindSpeedKt: 10,
  });
  for (const unsupported of [1, undefined]) {
    const refusal = execute(
      "operator",
      incompatibleConfig.body,
      incompatibleConfig.signature,
      "configure",
      unsupported as number,
    );
    assert.equal(refusal.ok, false);
    if (!refusal.ok)
      assert.equal(refusal.error, "INCOMPATIBLE_RESPONSE_VERSION");
    assert.deepEqual(send("observe").result.position, {
      latitude: 0,
      longitude: 0,
    });
  }
  assert.equal(
    client.request(
      "operator",
      incompatibleConfig.body,
      incompatibleConfig.signature,
    ).ok,
    true,
  );
  assert.equal(
    send("configure", {
      cruiseSpeedKt: 4,
      trueWindDirDeg: 20,
      trueWindSpeedKt: 10,
    }).ok,
    true,
  );
  assert.deepEqual(send("observe").result.position, {
    latitude: 1,
    longitude: 2,
  });
  const beforeInvalidConfiguration = send("observe").result;
  assert.equal(
    send("configure", {
      cruiseSpeedKt: -1,
      latitude: 5,
      trueWindDirDeg: 20,
      trueWindSpeedKt: 10,
    }).error,
    "INVALID_PAYLOAD",
  );
  assert.deepEqual(send("observe").result, beforeInvalidConfiguration);
  const forgedConfiguration = request("configure", {
    latitude: 5,
    cruiseSpeedKt: 4,
    trueWindDirDeg: 20,
    trueWindSpeedKt: 10,
  });
  assert.equal(
    client.request("operator", forgedConfiguration.body, randomBytes(32)).error,
    "UNAUTHENTICATED",
  );
  assert.throws(
    () =>
      client.request(
        "operator",
        forgedConfiguration.body,
        forgedConfiguration.signature,
      ),
    /CONTRACT_NOT_NEGOTIATED/,
  );
  assert.deepEqual(send("observe").result, beforeInvalidConfiguration);
  assert.equal(
    client.request(
      "operator",
      forgedConfiguration.body,
      forgedConfiguration.signature,
    ).ok,
    true,
  );
  assert.equal(send("observe").result.position.latitude, 5);
  assert.equal(
    send("configure", {
      cruiseSpeedKt: 4,
      trueWindDirDeg: 20,
      trueWindSpeedKt: 10,
    }).ok,
    true,
  );
  assert.equal(send("safety-stop").ok, true);
  assert.equal(send("observe").result.emergencyStop, true);
  assert.equal(
    send("configure", {
      cruiseSpeedKt: 4,
      trueWindDirDeg: 20,
      trueWindSpeedKt: 10,
    }).error,
    "SAFETY_STOP_ACTIVE",
  );
  assert.equal(send("reset").ok, true);
  assert.equal(send("observe").result.emergencyStop, false);
  assert.equal(send("stop").ok, true);
  const forbidden = request("physical-actuation");
  assert.equal(
    sim.execute("operator", forbidden.body, forbidden.signature),
    "FORBIDDEN",
  );
  const once = request("stop");
  assert.equal(client.request("operator", once.body, once.signature).ok, true);
  assert.equal(
    client.request("operator", once.body, once.signature).error,
    "REPLAY",
  );
  assert.equal(send("stop").ok, true);
  const bad = request("stop");
  assert.equal(
    client.request("operator", bad.body, randomBytes(32)).error,
    "UNAUTHENTICATED",
  );
  assert.throws(
    () => client.request("operator", bad.body, bad.signature),
    /CONTRACT_NOT_NEGOTIATED/,
  );
  assert.equal(send("observe").ok, true);
  assert.equal(client.request("operator", bad.body, bad.signature).ok, true);
  const valid = send("observe");
  const restricted = createSimulationClient({
    deviceId: sim.deviceId,
    epoch: sim.epoch,
    allowedCapabilities: ["observe"],
    responseVersion: MC32_SIMULATION_VERSION,
    execute: () => valid,
    validateResponse: validateMc32Response,
  });
  const restrictedInput = request("observe");
  assert.throws(
    () =>
      restricted.request(
        "operator",
        restrictedInput.body,
        restrictedInput.signature,
      ),
    /INVALID_RESPONSE/,
  );
  assert.equal(
    client.request("operator", restrictedInput.body, restrictedInput.signature)
      .ok,
    true,
  );
  for (const defect of [
    { version: 1 },
    { deviceId: "other" },
    { epoch: "other" },
    { extra: true },
    { ok: false },
    { result: { ...valid.result, capabilities: ["physical-actuation"] } },
    { result: { ...valid.result, position: { latitude: 91, longitude: 0 } } },
  ]) {
    const corrupt = createSimulationClient({
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      allowedCapabilities,
      responseVersion: MC32_SIMULATION_VERSION,
      execute: () => ({ ...valid, ...defect }),
      validateResponse: validateMc32Response,
    });
    const input = request("observe");
    assert.throws(
      () => corrupt.request("operator", input.body, input.signature),
      /INVALID_RESPONSE/,
    );
    assert.equal(
      client.request("operator", input.body, input.signature).ok,
      true,
    );
  }
  for (const error of ["SAFETY_STOP_ACTIVE", "SAFETY_RECOVERY_DENIED"]) {
    const corrupt = createSimulationClient({
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      allowedCapabilities,
      responseVersion: MC32_SIMULATION_VERSION,
      execute: () => {
        const { result: _result, ...base } = valid;
        return { ...base, ok: false, error };
      },
      validateResponse: validateMc32Response,
    });
    const input = request("observe");
    assert.throws(
      () => corrupt.request("operator", input.body, input.signature),
      /INVALID_RESPONSE/,
    );
    assert.equal(
      client.request("operator", input.body, input.signature).ok,
      true,
    );
  }
  const mismatch = request("safety-stop");
  assert.equal(
    execute(
      "operator",
      mismatch.body,
      mismatch.signature,
      "stop",
      MC32_SIMULATION_VERSION,
    ).error,
    "INVALID_PAYLOAD",
  );
  assert.equal(send("observe").result.emergencyStop, false);
  assert.equal(
    client.request("operator", mismatch.body, mismatch.signature).ok,
    true,
  );
  const observerKey = randomBytes(32);
  const observer = new AuthenticatedSimulation(
    new Map([
      [
        "observer",
        { key: observerKey, actions: ["observe"], expiresAt: now + 1 },
      ],
    ]),
    { latitude: 0, longitude: 0 },
    () => now,
  );
  let observerDispatches = 0;
  const observerClient = createSimulationClient({
    deviceId: observer.deviceId,
    epoch: observer.epoch,
    allowedCapabilities: ["observe"],
    responseVersion: MC32_SIMULATION_VERSION,
    execute: (...args: Parameters<typeof observer.executeContract>) => {
      observerDispatches++;
      return observer.executeContract(...args);
    },
    validateResponse: validateMc32Response,
  });
  const observerRequest = (action: string, extra = {}) => {
    const body = JSON.stringify({
      version: 1,
      deviceId: observer.deviceId,
      epoch: observer.epoch,
      scope: "isolated-simulator",
      issuedAt: now,
      nonce: (++nonce).toString(16).padStart(32, "0"),
      latitude: 0,
      longitude: 0,
      action,
      ...extra,
    });
    return observerClient.request(
      "observer",
      body,
      createHmac("sha256", observerKey)
        .update("observer\0")
        .update(body)
        .digest(),
    );
  };
  assert.deepEqual(observerRequest("observe").result.capabilities, ["observe"]);
  assert.throws(
    () =>
      observerRequest("configure", {
        cruiseSpeedKt: 1,
        trueWindDirDeg: 1,
        trueWindSpeedKt: 1,
      }),
    /CAPABILITY_NOT_GRANTED/,
  );
  assert.throws(() => observerRequest("reset"), /CAPABILITY_NOT_GRANTED/);
  assert.equal(observerDispatches, 1);
  const bypass = JSON.stringify({
    version: 1,
    deviceId: observer.deviceId,
    epoch: observer.epoch,
    scope: "isolated-simulator",
    issuedAt: now,
    nonce: (++nonce).toString(16).padStart(32, "0"),
    latitude: 0,
    longitude: 0,
    action: "configure",
    cruiseSpeedKt: 1,
    trueWindDirDeg: 1,
    trueWindSpeedKt: 1,
  });
  const bypassSignature = createHmac("sha256", observerKey)
    .update("observer\0")
    .update(bypass)
    .digest();
  assert.equal(
    observer.executeContract(
      "observer",
      bypass,
      bypassSignature,
      "configure",
      MC32_SIMULATION_VERSION,
    ).error,
    "FORBIDDEN",
  );
  assert.equal(observerRequest("observe").ok, true);
  observer.revoke("observer");
  assert.equal(observerRequest("observe").error, "UNAUTHENTICATED");
});
