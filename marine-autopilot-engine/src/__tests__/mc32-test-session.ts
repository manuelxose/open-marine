import { strict as assert } from "node:assert";
import { createHmac, randomBytes } from "node:crypto";
import { MC32_SIMULATION_VERSION } from "@omi/marine-data-contract";
import { AuthenticatedSimulation } from "../sim/authenticated-simulation.js";

export function openTestSession(
  sim: AuthenticatedSimulation,
  principal: string,
  key: Buffer,
) {
  const body = JSON.stringify({
    version: 1,
    deviceId: sim.deviceId,
    epoch: sim.epoch,
    scope: "isolated-simulator",
    issuedAt: 1_000_000,
    nonce: randomBytes(16).toString("hex"),
    latitude: 0,
    longitude: 0,
    action: "observe",
  });
  const signature = createHmac("sha256", key)
    .update(principal)
    .update("\0")
    .update(body)
    .digest();
  const session = sim.openSession(
    principal,
    body,
    signature,
    1,
    MC32_SIMULATION_VERSION,
  ).session;
  assert.ok(session);
  return session.id;
}

export function signTestRequest(
  principal: string,
  key: Buffer,
  body: string,
  session: string,
) {
  return createHmac("sha256", key)
    .update(principal)
    .update("\0")
    .update(body)
    .update("\0")
    .update(session)
    .digest();
}
