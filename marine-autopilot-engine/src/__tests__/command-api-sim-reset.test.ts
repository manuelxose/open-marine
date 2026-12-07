import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { CommandApi, type AutopilotCommands } from "../app/command-api.js";
import { Logger } from "../app/logger.js";

const TOKEN = "test-token-0123456789abcdef";

const commands = (ok: boolean, onCommand: () => void = () => undefined): AutopilotCommands => ({
  setMode: onCommand,
  engage: () => {
    onCommand();
    return { ok: true };
  },
  disengage: onCommand,
  setTargetRad: onCommand,
  dodgeRad: onCommand,
  clearFault: onCommand,
  getStatus: () => ({ state: "standby", mode: "compass", engaged: false, fault: "none" }),
  getTuning: () => ({
    kp: 1,
    ki: 0,
    kd: 0,
    deadbandDeg: 1,
    rudderLimitDeg: 35,
    pwmMin: 0.15,
    pwmMax: 1,
    currentLimitA: 10,
    voltageCutoff: 11.5,
  }),
  setTuning: () => commands(ok).getTuning(),
  emergencyStop: onCommand,
  driveTest: () => ({ ok: true }),
  resetSimulation: () => ok ? { ok: true } : { ok: false, reason: "simulation reset requires AP_MOTOR_BACKEND=sim" },
});

const withApi = async (
  api: CommandApi,
  run: (base: string) => Promise<void>,
): Promise<void> => {
  await api.start();
  const server = (api as unknown as { server: { address(): AddressInfo } }).server;
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await api.stop();
  }
};

const silent = new Logger("test", "error");

test("POST /sim/reset returns 409 when simulation reset is unavailable", async () => {
  await withApi(new CommandApi(0, commands(false), silent, "127.0.0.1", TOKEN), async (base) => {
    const response = await fetch(`${base}/sim/reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        origin: { latitude: 42.24, longitude: -8.72 },
        cruiseSpeedKt: 5,
        trueWindDirDeg: 45,
        trueWindSpeedKt: 12,
      }),
    });
    assert.equal(response.status, 409);
  });
});

test("commands without the bearer token are rejected before reaching the engine", async () => {
  let calls = 0;
  const api = new CommandApi(0, commands(true, () => calls++), silent, "127.0.0.1", TOKEN);
  await withApi(api, async (base) => {
    for (const [method, path, authorization] of [
      ["POST", "/sim/reset", ""],
      ["POST", "/vessels/self/autopilots/_default/engage", ""],
      ["PUT", "/vessels/self/autopilots/_default/target", "Bearer forged"],
      ["POST", "/vessels/self/autopilots/_default/estop", `Basic ${TOKEN}`],
    ] as const) {
      const response = await fetch(`${base}${path}`, { method, headers: { authorization }, body: "{}" });
      assert.equal(response.status, 401, `${method} ${path}`);
      assert.deepEqual(await response.json(), { error: "autopilot token required" });
    }
    assert.equal(calls, 0);

    const status = await fetch(`${base}/status`);
    assert.equal(status.status, 200, "reads stay open");

    const engage = await fetch(`${base}/vessels/self/autopilots/_default/engage`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(engage.status, 200);
    assert.equal(calls, 1);
  });
});

test("an API without a token rejects every command", async () => {
  let calls = 0;
  await withApi(new CommandApi(0, commands(true, () => calls++), silent), async (base) => {
    const response = await fetch(`${base}/vessels/self/autopilots/_default/engage`, {
      method: "POST",
      headers: { Authorization: "Bearer " },
    });
    assert.equal(response.status, 401);
    assert.equal(calls, 0);
  });
});
