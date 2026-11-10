import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { AuthenticatedSimulation } from "../sim/authenticated-simulation.js";

test("authenticated simulation is scoped, fresh, single-use and isolated", () => {
  const key = randomBytes(32);
  const observerKey = randomBytes(32);
  let now = 1_000_000;
  const sim = new AuthenticatedSimulation(
    new Map([
      ["operator", { key, actions: ["stop", "reset"], expiresAt: now + 1000 }],
      [
        "observer",
        { key: observerKey, actions: ["stop"], expiresAt: now + 1000 },
      ],
    ]),
    { latitude: 1, longitude: 2 },
    () => now,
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
  const signed = (input: unknown, principal = "operator") => {
    const body = JSON.stringify(input);
    return sim.execute(
      principal,
      body,
      createHmac("sha256", principal === "observer" ? observerKey : key)
        .update(principal)
        .update("\0")
        .update(body)
        .digest(),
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
  assert.equal(sim.getState().lat, 42);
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
    ["operator", { key, actions: ["reset" as const], expiresAt: 2_000_000 }],
  ]);
  const make = () =>
    new AuthenticatedSimulation(
      grants,
      { latitude: 1, longitude: 2 },
      () => 1_000_000,
    );
  const first = make();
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
    .digest();
  assert.equal(first.execute("operator", body, signature), "OK");
  const second = make();
  assert.equal(second.execute("operator", body, signature), "FORBIDDEN");
  assert.equal(second.getState().lat, 1);
});

test("safety stop requires its own grant and is single-use", () => {
  const key = randomBytes(32);
  const observerKey = randomBytes(32);
  const sim = new AuthenticatedSimulation(
    new Map([
      ["safety", { key, actions: ["safety-stop"], expiresAt: 2_000_000 }],
      [
        "observer",
        { key: observerKey, actions: ["stop"], expiresAt: 2_000_000 },
      ],
    ]),
    { latitude: 1, longitude: 2 },
    () => 1_000_000,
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
  const send = (principal: string, secret: Buffer) =>
    sim.execute(
      principal,
      body,
      createHmac("sha256", secret)
        .update(principal)
        .update("\0")
        .update(body)
        .digest(),
    );
  assert.equal(send("observer", observerKey), "FORBIDDEN");
  assert.equal(sim.getSafetyState().emergencyStop, false);
  assert.equal(send("safety", key), "OK");
  assert.equal(sim.getSafetyState().emergencyStop, true);
  assert.equal(send("safety", key), "REPLAY");
});

test("clock rollback cannot revive a pruned nonce", () => {
  const key = randomBytes(32);
  let now = 1_000_000;
  const sim = new AuthenticatedSimulation(
    new Map([["operator", { key, actions: ["reset"], expiresAt: 2_000_000 }]]),
    { latitude: 1, longitude: 2 },
    () => now,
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
  const send = (value: typeof command) => {
    const body = JSON.stringify(value);
    return sim.execute(
      "operator",
      body,
      createHmac("sha256", key).update("operator\0").update(body).digest(),
    );
  };
  assert.equal(send(command), "OK");
  now += 31_000;
  assert.equal(
    send({ ...command, nonce: "b".repeat(32), issuedAt: now }),
    "OK",
  );
  now -= 31_000;
  assert.equal(send(command), "UNAUTHENTICATED");
});
