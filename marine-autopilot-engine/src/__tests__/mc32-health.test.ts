import { strict as assert } from "node:assert";
import { createHmac, randomBytes } from "node:crypto";
import { test } from "node:test";
import { AuthenticatedSimulation } from "../sim/authenticated-simulation.js";
import { openTestSession, signTestRequest } from "./mc32-test-session.js";

test("simulated health faults latch the real simulator until healthy authorized recovery", () => {
  const key = randomBytes(32);
  const health = {
    application: true,
    communications: true,
    gnss: true,
    observationsFresh: true,
    observationsConsistent: true,
    watchdog: true,
    manualOverrideReleased: true,
    simulatedPrerequisites: true,
  };
  const fields = Object.keys(health) as (keyof typeof health)[];
  const sim = new AuthenticatedSimulation(
    new Map([
      [
        "operator",
        {
          key,
          actions: ["observe", "configure", "reset", "stop", "safety-stop"],
          expiresAt: 2_000_000,
        },
      ],
    ]),
    { latitude: 0, longitude: 0 },
    () => 1_000_000,
    () => true,
    () => fields.every((field) => health[field] === true),
  );
  const session = openTestSession(sim, "operator", key);
  let sequence = 0;
  const request = (action: string, latitude = 0) => {
    const payload = JSON.stringify({
      version: 1,
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      scope: "isolated-simulator",
      issuedAt: 1_000_000,
      nonce: (++sequence).toString(16).padStart(32, "0"),
      latitude,
      longitude: 0,
      action,
      ...(action === "configure"
        ? { cruiseSpeedKt: 1, trueWindDirDeg: 10, trueWindSpeedKt: 1 }
        : {}),
    });
    return {
      payload,
      signature: signTestRequest("operator", key, payload, session),
    };
  };
  const send = (action: string, latitude = 0) => {
    const r = request(action, latitude);
    return sim.execute("operator", r.payload, r.signature, session);
  };
  for (const name of fields) {
    assert.equal(send("configure", 3), "OK", name);
    const before = JSON.parse(send("observe")).state;
    health[name] = false;
    const denied = request("configure", 5);
    assert.equal(
      sim.execute("operator", denied.payload, denied.signature, session),
      "SAFETY_STOP_ACTIVE",
      name,
    );
    const stopped = JSON.parse(send("observe"));
    assert.equal(stopped.emergencyStop, true, name);
    assert.deepEqual(stopped.state, before, name);
    assert.equal(send("reset"), "SAFETY_RECOVERY_DENIED", name);
    assert.equal(send("stop"), "OK", name);
    health[name] = true;
    assert.equal(
      sim.execute("operator", denied.payload, denied.signature, session),
      "REPLAY",
      name,
    );
    assert.equal(send("configure"), "SAFETY_STOP_ACTIVE", name);
    assert.equal(send("reset"), "OK", name);
    assert.equal(send("configure", 5), "OK", name);
    assert.equal(JSON.parse(send("observe")).state.lat, 5, name);
  }
});

test("missing, malformed or throwing simulated health fails closed", () => {
  const key = randomBytes(32);
  for (const health of [
    undefined,
    () => false,
    () => "true" as unknown as boolean,
    () => {
      throw new Error("fault");
    },
  ]) {
    const sim = new AuthenticatedSimulation(
      new Map([
        [
          "operator",
          { key, actions: ["observe", "configure"], expiresAt: 2_000_000 },
        ],
      ]),
      { latitude: 0, longitude: 0 },
      () => 1_000_000,
      () => true,
      health,
    );
    const session = openTestSession(sim, "operator", key);
    const payload = JSON.stringify({
      version: 1,
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      scope: "isolated-simulator",
      issuedAt: 1_000_000,
      nonce: "a".repeat(32),
      latitude: 0,
      longitude: 0,
      action: "configure",
      cruiseSpeedKt: 1,
      trueWindDirDeg: 10,
      trueWindSpeedKt: 1,
    });
    const signature = signTestRequest("operator", key, payload, session);
    assert.equal(
      sim.execute("operator", payload, signature, session),
      "SAFETY_STOP_ACTIVE",
    );
  }
});

test("unauthenticated requests cannot trigger simulated health evaluation", () => {
  const key = randomBytes(32);
  let calls = 0;
  const sim = new AuthenticatedSimulation(
    new Map([
      ["operator", { key, actions: ["observe"], expiresAt: 2_000_000 }],
    ]),
    { latitude: 0, longitude: 0 },
    () => 1_000_000,
    () => true,
    () => {
      calls++;
      return false;
    },
  );
  const payload = JSON.stringify({
    version: 1,
    deviceId: sim.deviceId,
    epoch: sim.epoch,
    scope: "isolated-simulator",
    issuedAt: 1_000_000,
    nonce: "a".repeat(32),
    latitude: 0,
    longitude: 0,
    action: "observe",
  });
  assert.equal(
    sim.execute("operator", payload, randomBytes(32)),
    "UNAUTHENTICATED",
  );
  assert.equal(calls, 0);
  const signature = createHmac("sha256", key)
    .update("operator\0")
    .update(payload)
    .digest();
  assert.equal(
    JSON.parse(sim.execute("operator", payload, signature)).emergencyStop,
    true,
  );
  assert.equal(calls, 1);
});
