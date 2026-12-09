import { strict as assert } from "node:assert";
import { createHmac, randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  MC32_SIMULATION_VERSION,
  validateMc32Response,
} from "@omi/marine-data-contract";
import { AuthenticatedSimulation } from "../sim/authenticated-simulation.js";

test("observation response requires the actual observation capability", () => {
  const key = randomBytes(32);
  const start = { latitude: 0, longitude: 0 };
  const sim = new AuthenticatedSimulation(
    new Map([["reader", { key, actions: ["observe"], expiresAt: 2000000 }]]),
    start,
    () => 1000000,
    undefined,
    () => true,
  );
  const payload = JSON.stringify({
    version: 1,
    deviceId: sim.deviceId,
    epoch: sim.epoch,
    scope: "isolated-simulator",
    issuedAt: 1000000,
    nonce: "a".repeat(32),
    latitude: 0,
    longitude: 0,
    action: "observe",
  });
  const signature = createHmac("sha256", key)
    .update("reader\0")
    .update(payload)
    .digest();
  const response = sim.executeContract(
    "reader",
    payload,
    signature,
    "observe",
    MC32_SIMULATION_VERSION,
  );
  assert.equal(response.ok, true);
  if (!response.ok || !response.result) throw new Error("Missing observation");
  const expected = {
    action: "observe" as const,
    deviceId: sim.deviceId,
    epoch: sim.epoch,
    allowedCapabilities: ["observe" as const, "configure" as const],
  };
  assert.equal(validateMc32Response(response, expected), true);
  for (const capabilities of [
    [],
    ["configure"],
    ["observe", "observe"],
    ["observe", "physical-actuation"],
  ]) {
    assert.equal(
      validateMc32Response(
        { ...response, result: { ...response.result, capabilities } },
        expected,
      ),
      false,
    );
    assert.equal(validateMc32Response(response, expected), true);
  }
  assert.throws(
    () =>
      new AuthenticatedSimulation(
        new Map([
          [
            "reader",
            { key, actions: ["observe", "observe"], expiresAt: 2000000 },
          ],
        ]),
        start,
      ),
    /Invalid simulation credentials/,
  );
});
