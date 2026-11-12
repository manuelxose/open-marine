import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { AuthenticatedSimulation } from "../sim/authenticated-simulation.js";
import { MC32_SIMULATION_VERSION } from "@omi/marine-data-contract";
import { openTestSession, signTestRequest } from "./mc32-test-session.js";

test("simulated stop recovery fails closed and consumes denied request nonces", () => {
  const key = randomBytes(32);
  const grants = new Map([
    [
      "operator",
      {
        key,
        actions: ["safety-stop" as const, "reset" as const, "observe" as const],
        expiresAt: 2_000_000,
      },
    ],
  ]);
  for (const ready of [
    undefined,
    () => false,
    () => {
      throw new Error("fault");
    },
    () => "true" as unknown as boolean,
  ]) {
    const sim = new AuthenticatedSimulation(
      grants,
      { latitude: 0, longitude: 0 },
      () => 1_000_000,
      ready,
      () => true,
    );
    const session = openTestSession(sim, "operator", key);
    const request = (action: string, nonce: string) => {
      const body = JSON.stringify({
        version: 1,
        deviceId: sim.deviceId,
        epoch: sim.epoch,
        scope: "isolated-simulator",
        issuedAt: 1_000_000,
        nonce: nonce.repeat(32),
        latitude: 0,
        longitude: 0,
        action,
      });
      return {
        body,
        signature: signTestRequest("operator", key, body, session),
      };
    };
    const stop = request("safety-stop", "a");
    assert.equal(
      sim.execute("operator", stop.body, stop.signature, session),
      "OK",
    );
    const reset = request("reset", "b");
    assert.equal(
      sim.execute("operator", reset.body, randomBytes(32)),
      "UNAUTHENTICATED",
    );
    assert.equal(
      sim.execute("operator", reset.body, reset.signature, session),
      "SAFETY_RECOVERY_DENIED",
    );
    assert.equal(
      sim.execute("operator", reset.body, reset.signature, session),
      "REPLAY",
    );
    const secondReset = request("reset", "d");
    const denied = sim.executeSafetyContract(
      "operator",
      secondReset.body,
      secondReset.signature,
      "reset",
      MC32_SIMULATION_VERSION,
      session,
    );
    assert.equal(denied.response.version, 3);
    assert.equal(denied.response.ok, false);
    if (!denied.response.ok)
      assert.equal(denied.response.error, "SAFETY_RECOVERY_DENIED");
    assert.equal(denied.event, null);
    const observe = request("observe", "c");
    assert.equal(
      JSON.parse(
        sim.execute("operator", observe.body, observe.signature, session),
      ).emergencyStop,
      true,
    );
  }
  let healthy = false;
  const sim = new AuthenticatedSimulation(
    grants,
    { latitude: 0, longitude: 0 },
    () => 1_000_000,
    () => healthy,
    () => true,
  );
  const session = openTestSession(sim, "operator", key);
  const send = (action: string, nonce: string) => {
    const body = JSON.stringify({
      version: 1,
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      scope: "isolated-simulator",
      issuedAt: 1_000_000,
      nonce: nonce.repeat(32),
      latitude: 0,
      longitude: 0,
      action,
    });
    return sim.execute(
      "operator",
      body,
      signTestRequest("operator", key, body, session),
      session,
    );
  };
  assert.equal(send("safety-stop", "a"), "OK");
  assert.equal(send("reset", "b"), "SAFETY_RECOVERY_DENIED");
  healthy = true;
  assert.equal(send("reset", "b"), "REPLAY");
  assert.equal(send("reset", "c"), "OK");
  assert.equal(JSON.parse(send("observe", "d")).emergencyStop, false);
});

test("nonce replay is isolated per signing principal", () => {
  const firstKey = randomBytes(32);
  const secondKey = randomBytes(32);
  const sim = new AuthenticatedSimulation(
    new Map([
      [
        "first",
        {
          key: firstKey,
          actions: ["stop" as const, "observe" as const],
          expiresAt: 2_000_000,
        },
      ],
      [
        "second",
        {
          key: secondKey,
          actions: ["stop" as const, "observe" as const],
          expiresAt: 2_000_000,
        },
      ],
    ]),
    { latitude: 0, longitude: 0 },
    () => 1_000_000,
  );
  const sessions = new Map([
    ["first", openTestSession(sim, "first", firstKey)],
    ["second", openTestSession(sim, "second", secondKey)],
  ]);
  const body = JSON.stringify({
    version: 1,
    deviceId: sim.deviceId,
    epoch: sim.epoch,
    scope: "isolated-simulator",
    issuedAt: 1_000_000,
    nonce: "a".repeat(32),
    latitude: 0,
    longitude: 0,
    action: "stop",
  });
  const send = (principal: string, key: Buffer) =>
    sim.execute(
      principal,
      body,
      signTestRequest(principal, key, body, sessions.get(principal)!),
      sessions.get(principal),
    );
  assert.equal(send("first", firstKey), "OK");
  assert.equal(send("second", secondKey), "OK");
  assert.equal(send("first", firstKey), "REPLAY");
  assert.equal(send("second", secondKey), "REPLAY");
});
