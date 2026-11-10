import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SimWorld } from "../sim/sim-world.js";

// Test-only issuer and consumer: no HTTP route, engine, or actuator reference.
test("authenticated simulation commands are scoped, fresh and single-use", () => {
  const key = randomBytes(32);
  const now = 1_000_000;
  const world = new SimWorld({ startLat: 1, startLon: 2 });
  const used = new Set<string>();
  type Command = {
    version: 1;
    scope: string;
    action: string;
    nonce: string;
    issuedAt: number;
    latitude: number;
    longitude: number;
  };
  const sign = (command: Command) =>
    createHmac("sha256", key).update(JSON.stringify(command)).digest();
  const execute = (command: Command, mac: Buffer) => {
    const expected = sign(command);
    if (mac.length !== expected.length || !timingSafeEqual(mac, expected))
      return "UNAUTHENTICATED";
    if (
      command.version !== 1 ||
      command.scope !== "isolated-simulator" ||
      !["stop", "reset"].includes(command.action)
    )
      return "FORBIDDEN";
    if (
      !/^[a-f0-9]{32}$/.test(command.nonce) ||
      !Number.isSafeInteger(command.issuedAt) ||
      Math.abs(now - command.issuedAt) > 30_000
    )
      return "STALE_OR_INVALID";
    if (
      !Number.isFinite(command.latitude) ||
      Math.abs(command.latitude) > 90 ||
      !Number.isFinite(command.longitude) ||
      Math.abs(command.longitude) > 180
    )
      return "INVALID_PAYLOAD";
    if (used.has(command.nonce)) return "REPLAY";
    used.add(command.nonce);
    if (command.action === "stop") world.stop();
    else
      world.reset({
        origin: { latitude: command.latitude, longitude: command.longitude },
      });
    return "OK";
  };
  const command: Command = {
    version: 1,
    scope: "isolated-simulator",
    action: "reset",
    nonce: "a".repeat(32),
    issuedAt: now,
    latitude: 42,
    longitude: -8,
  };
  assert.equal(execute(command, randomBytes(32)), "UNAUTHENTICATED");
  assert.equal(
    execute({ ...command, latitude: 43 }, sign(command)),
    "UNAUTHENTICATED",
  );
  for (const change of [
    { scope: "hardware" },
    { action: "engage" },
    { version: 2 },
  ]) {
    const denied = { ...command, ...change } as Command;
    assert.equal(execute(denied, sign(denied)), "FORBIDDEN");
  }
  const stale = { ...command, issuedAt: now - 30_001 };
  assert.equal(execute(stale, sign(stale)), "STALE_OR_INVALID");
  const invalid = { ...command, latitude: 91 };
  assert.equal(execute(invalid, sign(invalid)), "INVALID_PAYLOAD");
  assert.equal(execute(command, sign(command)), "OK");
  assert.equal(world.getState().lat, 42);
  assert.equal(execute(command, sign(command)), "REPLAY");
  const stop = { ...command, action: "stop", nonce: "b".repeat(32) };
  assert.equal(execute(stop, sign(stop)), "OK");
});
