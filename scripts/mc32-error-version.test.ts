import { strict as assert } from "node:assert";
import { createHmac, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  MC32_SIMULATION_VERSION,
  validateMc32Response,
  validateMc32Session,
} from "@omi/marine-data-contract";
import { AuthenticatedSimulation } from "../marine-autopilot-engine/src/sim/authenticated-simulation.js";

test("incompatible versions and inconsistent errors preserve state and allow recovery", async () => {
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
          actions: ["observe", "configure"],
          expiresAt: now + 60_000,
        },
      ],
    ]),
    { latitude: 0, longitude: 0 },
    () => now,
    undefined,
    () => true,
  );
  let corruptError = false;
  const client = createSimulationClient({
    deviceId: sim.deviceId,
    epoch: sim.epoch,
    allowedCapabilities: ["observe", "configure"],
    responseVersion: MC32_SIMULATION_VERSION,
    now: () => now,
    validateResponse: validateMc32Response,
    validateSession: validateMc32Session,
    openSession: sim.openSession.bind(sim),
    execute: (...args: Parameters<typeof sim.executeContract>) =>
      corruptError
        ? {
            contract: "org.openmarine.mc32.simulation-response",
            version: MC32_SIMULATION_VERSION,
            action: "configure",
            deviceId: sim.deviceId,
            epoch: sim.epoch,
            ok: false,
            error: "SAFETY_RECOVERY_DENIED",
          }
        : sim.executeContract(...args),
  });
  let nonce = 0;
  function request(action: "observe" | "configure", latitude = 0) {
    const body = JSON.stringify({
      version: 1,
      deviceId: sim.deviceId,
      epoch: sim.epoch,
      scope: "isolated-simulator",
      issuedAt: now,
      nonce: (++nonce).toString(16).padStart(32, "0"),
      latitude,
      longitude: 0,
      action,
      ...(action === "configure"
        ? { cruiseSpeedKt: 4, trueWindDirDeg: 20, trueWindSpeedKt: 10 }
        : {}),
    });
    const hmac = createHmac("sha256", key).update("operator\0").update(body);
    if (action !== "observe") hmac.update("\0").update(client.sessionId());
    return { body, signature: hmac.digest() };
  }
  const send = (action: "observe" | "configure", latitude = 0) => {
    const { body, signature } = request(action, latitude);
    return client.request("operator", body, signature);
  };
  assert.equal(send("observe").result.position.latitude, 0);
  const command = request("configure", 5);
  const incompatible = sim.executeContract(
    "operator",
    command.body,
    command.signature,
    "configure",
    MC32_SIMULATION_VERSION - 1,
    client.sessionId(),
  );
  assert.equal(incompatible.ok, false);
  assert.equal(incompatible.error, "INCOMPATIBLE_RESPONSE_VERSION");
  assert.equal(send("observe").result.position.latitude, 0);
  assert.equal(send("configure", 2).ok, true);
  assert.equal(send("observe").result.position.latitude, 2);
  corruptError = true;
  assert.throws(() => send("configure", 7), /INVALID_RESPONSE/);
  assert.equal(client.sessionId(), null);
  corruptError = false;
  assert.equal(send("observe").result.position.latitude, 2);
  assert.equal(send("configure", 7).ok, true);
  assert.equal(send("observe").result.position.latitude, 7);
});
