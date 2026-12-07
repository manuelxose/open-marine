import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { MC32_SIMULATION_VERSION } from "@omi/marine-data-contract";
import {
  AuthenticatedSimulation,
  type SimulationRequest,
} from "../sim/authenticated-simulation.js";

function open(
  sim: AuthenticatedSimulation,
  principal: string,
  key: Buffer,
  now: number,
) {
  const body = JSON.stringify({
    version: 1,
    epoch: sim.epoch,
    deviceId: sim.deviceId,
    scope: "isolated-simulator",
    action: "observe",
    nonce: randomBytes(16).toString("hex"),
    issuedAt: now,
    latitude: 0,
    longitude: 0,
  });
  const session = sim.openSession(
    principal,
    body,
    createHmac("sha256", key)
      .update(principal)
      .update("\0")
      .update(body)
      .digest(),
    1,
    MC32_SIMULATION_VERSION,
  ).session;
  assert.ok(session);
  return session.id;
}

function observe(
  sim: AuthenticatedSimulation,
  principal: string,
  key: Buffer,
  nonce: string,
  now: number,
) {
  const body = JSON.stringify({
    version: 1 as const,
    epoch: sim.epoch,
    deviceId: sim.deviceId,
    scope: "isolated-simulator" as const,
    action: "observe",
    nonce: nonce.repeat(32),
    issuedAt: now,
    latitude: 0,
    longitude: 0,
  });
  return JSON.parse(
    sim.execute(
      principal,
      body,
      createHmac("sha256", key)
        .update(principal)
        .update("\0")
        .update(body)
        .digest(),
    ),
  );
}

test("authenticated simulation is scoped, fresh, single-use and isolated", () => {
  const key = randomBytes(32);
  const observerKey = randomBytes(32);
  let now = 1_000_000;
  const sim = new AuthenticatedSimulation(
    new Map([
      [
        "operator",
        { key, actions: ["stop", "reset", "observe"], expiresAt: now + 1000 },
      ],
      [
        "observer",
        { key: observerKey, actions: ["stop"], expiresAt: now + 1000 },
      ],
    ]),
    { latitude: 1, longitude: 2 },
    () => now,
    undefined,
    () => true,
  );
  const command = {
    version: 1,
    epoch: sim.epoch,
    deviceId: sim.deviceId,
    scope: "isolated-simulator",
    action: "reset",
    nonce: "a".repeat(32),
    issuedAt: now,
    latitude: 42,
    longitude: -8,
  };
  const session = open(sim, "operator", key, now);
  const signed = (input: unknown, principal = "operator") => {
    const body = JSON.stringify(input);
    return sim.execute(
      principal,
      body,
      createHmac("sha256", principal === "observer" ? observerKey : key)
        .update(principal)
        .update("\0")
        .update(body)
        .update("\0")
        .update(session)
        .digest(),
      session,
    );
  };
  assert.throws(
    () =>
      new AuthenticatedSimulation(
        new Map([
          [
            "operator",
            { key: Buffer.alloc(1), actions: ["stop"], expiresAt: now + 1000 },
          ],
        ]),
        {
          latitude: 1,
          longitude: 2,
        },
      ),
  );
  assert.equal(signed(command, "unknown"), "UNAUTHENTICATED");
  assert.equal(signed(command, "observer"), "FORBIDDEN");
  const body = JSON.stringify(command);
  assert.equal(
    sim.execute(
      "operator",
      body,
      createHmac("sha256", observerKey)
        .update("operator\0")
        .update(body)
        .digest(),
    ),
    "UNAUTHENTICATED",
  );
  assert.equal(
    sim.execute("operator", JSON.stringify(command), randomBytes(32)),
    "UNAUTHENTICATED",
  );
  for (const change of [
    { scope: "hardware" },
    { deviceId: "other-simulator" },
    { action: "engage" },
    { action: "physical-actuation" },
    { version: 2 },
  ])
    assert.equal(signed({ ...command, ...change }), "FORBIDDEN");
  assert.equal(
    signed({ ...command, issuedAt: now - 30_001 }),
    "STALE_OR_INVALID",
  );
  assert.equal(signed({ ...command, latitude: 91 }), "INVALID_PAYLOAD");
  assert.equal(signed({ ...command, extra: true }), "INVALID_PAYLOAD");
  assert.equal(signed(command), "OK");
  assert.equal(observe(sim, "operator", key, "e", now).state.lat, 42);
  assert.equal(signed(command), "REPLAY");
  assert.equal(
    signed({ ...command, action: "stop", nonce: "b".repeat(32) }),
    "OK",
  );
  sim.revoke("operator");
  assert.equal(
    signed({ ...command, nonce: "c".repeat(32) }),
    "UNAUTHENTICATED",
  );
  now += 1000;
  assert.equal(
    signed({ ...command, action: "stop", nonce: "d".repeat(32) }, "observer"),
    "UNAUTHENTICATED",
  );
});

test("a signed command cannot be replayed after instance restart", () => {
  const key = randomBytes(32);
  const grants = new Map([
    [
      "operator",
      {
        key,
        actions: ["reset" as const, "observe" as const],
        expiresAt: 2_000_000,
      },
    ],
  ]);
  const make = () =>
    new AuthenticatedSimulation(
      grants,
      { latitude: 1, longitude: 2 },
      () => 1_000_000,
      undefined,
      () => true,
    );
  const first = make();
  const session = open(first, "operator", key, 1_000_000);
  const body = JSON.stringify({
    version: 1,
    epoch: first.epoch,
    deviceId: first.deviceId,
    scope: "isolated-simulator",
    action: "reset",
    nonce: "a".repeat(32),
    issuedAt: 1_000_000,
    latitude: 42,
    longitude: -8,
  });
  const signature = createHmac("sha256", key)
    .update("operator\0")
    .update(body)
    .update("\0")
    .update(session)
    .digest();
  assert.equal(first.execute("operator", body, signature, session), "OK");
  const second = make();
  assert.equal(
    second.execute("operator", body, signature, session),
    "FORBIDDEN",
  );
  assert.equal(observe(second, "operator", key, "e", 1_000_000).state.lat, 1);
});

test("safety stop requires its own grant and is single-use", () => {
  const key = randomBytes(32);
  const observerKey = randomBytes(32);
  const sim = new AuthenticatedSimulation(
    new Map([
      [
        "safety",
        { key, actions: ["safety-stop", "observe"], expiresAt: 2_000_000 },
      ],
      [
        "observer",
        { key: observerKey, actions: ["stop"], expiresAt: 2_000_000 },
      ],
    ]),
    { latitude: 1, longitude: 2 },
    () => 1_000_000,
    undefined,
    () => true,
  );
  const body = JSON.stringify({
    version: 1,
    epoch: sim.epoch,
    deviceId: sim.deviceId,
    scope: "isolated-simulator",
    action: "safety-stop",
    nonce: "d".repeat(32),
    issuedAt: 1_000_000,
    latitude: 1,
    longitude: 2,
  });
  const session = open(sim, "safety", key, 1_000_000);
  const send = (principal: string, secret: Buffer) =>
    sim.execute(
      principal,
      body,
      createHmac("sha256", secret)
        .update(principal)
        .update("\0")
        .update(body)
        .update("\0")
        .update(session)
        .digest(),
      session,
    );
  assert.equal(send("observer", observerKey), "FORBIDDEN");
  assert.equal(
    observe(sim, "safety", key, "e", 1_000_000).emergencyStop,
    false,
  );
  assert.equal(send("safety", key), "OK");
  assert.equal(observe(sim, "safety", key, "f", 1_000_000).emergencyStop, true);
  assert.equal(send("safety", key), "REPLAY");
});

test("observation and configuration have separate scoped permissions", () => {
  const readerKey = randomBytes(32);
  const configKey = randomBytes(32);
  const safetyKey = randomBytes(32);
  const sim = new AuthenticatedSimulation(
    new Map([
      [
        "reader",
        { key: readerKey, actions: ["observe"], expiresAt: 2_000_000 },
      ],
      [
        "config",
        {
          key: configKey,
          actions: ["configure", "observe"],
          expiresAt: 2_000_000,
        },
      ],
      [
        "safety",
        {
          key: safetyKey,
          actions: ["safety-stop", "reset", "observe"],
          expiresAt: 2_000_000,
        },
      ],
    ]),
    { latitude: 1, longitude: 2 },
    () => 1_000_000,
    () => true,
    () => true,
  );
  const base = {
    version: 1 as const,
    epoch: sim.epoch,
    deviceId: sim.deviceId,
    scope: "isolated-simulator" as const,
    issuedAt: 1_000_000,
    latitude: 1,
    longitude: 2,
  };
  const sessions = new Map([
    ["config", open(sim, "config", configKey, 1_000_000)],
    ["safety", open(sim, "safety", safetyKey, 1_000_000)],
  ]);
  const send = (principal: string, secret: Buffer, command: object) => {
    const body = JSON.stringify(command);
    const session = sessions.get(principal);
    const mac = createHmac("sha256", secret)
      .update(principal)
      .update("\0")
      .update(body);
    if (session) mac.update("\0").update(session);
    return sim.execute(principal, body, mac.digest(), session);
  };
  const configure = {
    ...base,
    action: "configure",
    nonce: "1".repeat(32),
    cruiseSpeedKt: 8,
    trueWindDirDeg: 90,
    trueWindSpeedKt: 15,
  } satisfies SimulationRequest;
  assert.equal(send("reader", readerKey, configure), "FORBIDDEN");
  assert.equal(
    send("config", configKey, { ...configure, cruiseSpeedKt: 31 }),
    "INVALID_PAYLOAD",
  );
  assert.equal(send("config", configKey, configure), "OK");
  assert.equal(send("config", configKey, configure), "REPLAY");
  const observationRequest = {
    ...base,
    action: "observe",
    nonce: "2".repeat(32),
  };
  assert.equal(send("safety", safetyKey, configure), "FORBIDDEN");
  const response = JSON.parse(send("reader", readerKey, observationRequest));
  assert.equal(response.version, 1);
  assert.equal(response.deviceId, sim.deviceId);
  assert.equal(response.epoch, sim.epoch);
  assert.deepEqual(response.capabilities, ["observe"]);
  assert.equal(response.state.sogKt, 8);
  assert.equal(send("reader", readerKey, observationRequest), "REPLAY");
  assert.equal(
    send("safety", safetyKey, {
      ...base,
      action: "safety-stop",
      nonce: "3".repeat(32),
    }),
    "OK",
  );
  assert.equal(
    send("config", configKey, { ...configure, nonce: "4".repeat(32) }),
    "SAFETY_STOP_ACTIVE",
  );
  assert.equal(
    observe(sim, "reader", readerKey, "5", 1_000_000).emergencyStop,
    true,
  );
  assert.equal(
    send("safety", safetyKey, {
      ...base,
      action: "reset",
      nonce: "6".repeat(32),
    }),
    "OK",
  );
  assert.equal(
    send("config", configKey, { ...configure, nonce: "4".repeat(32) }),
    "REPLAY",
  );
  assert.equal(
    send("config", configKey, { ...configure, nonce: "7".repeat(32) }),
    "OK",
  );
});

test("clock rollback cannot revive a pruned nonce", () => {
  const key = randomBytes(32);
  let now = 1_000_000;
  const sim = new AuthenticatedSimulation(
    new Map([
      [
        "operator",
        { key, actions: ["reset", "observe"], expiresAt: 2_000_000 },
      ],
    ]),
    { latitude: 1, longitude: 2 },
    () => now,
    undefined,
    () => true,
  );
  const command = {
    version: 1,
    epoch: sim.epoch,
    deviceId: sim.deviceId,
    scope: "isolated-simulator",
    action: "reset",
    nonce: "a".repeat(32),
    issuedAt: now,
    latitude: 42,
    longitude: -8,
  };
  let session = open(sim, "operator", key, now);
  const send = (value: typeof command) => {
    const body = JSON.stringify(value);
    return sim.execute(
      "operator",
      body,
      createHmac("sha256", key)
        .update("operator\0")
        .update(body)
        .update("\0")
        .update(session)
        .digest(),
      session,
    );
  };
  assert.equal(send(command), "OK");
  now += 31_000;
  session = open(sim, "operator", key, now);
  assert.equal(
    send({ ...command, nonce: "b".repeat(32), issuedAt: now }),
    "OK",
  );
  now -= 31_000;
  assert.equal(send(command), "UNAUTHENTICATED");
});
