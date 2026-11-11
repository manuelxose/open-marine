import { test } from "node:test";
import assert from "node:assert/strict";
import { CommandApi } from "../app/command-api.ts";

test("all command requests are rejected without calling the engine", async () => {
  let calls = 0;
  const commands = new Proxy({}, { get: () => () => { calls++; return {}; } });
  const api = new CommandApi(0, commands, { info() {} });
  await api.start();
  const { port } = api.server.address();
  try {
    const before = await fetch(`http://127.0.0.1:${port}/status`);
    assert.equal(before.status, 200);
    assert.deepEqual(await before.json(), { ok: true, autopilot: {} });
    assert.equal(calls, 1);
    for (const [method, path, authorization] of [
      ["POST", "/sim/reset", ""],
      ["PUT", "/vessels/self/autopilots/_default/engage", ""],
      ["PUT", "/vessels/self/autopilots/_default/drive-test", "Bearer forged"],
      ["DELETE", "/vessels/self/autopilots/_default/estop", "Bearer forged"],
    ]) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method, headers: { authorization }, body: "{}",
      });
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: "command execution disabled" });
      assert.equal(calls, 1);
    }
    const after = await fetch(`http://127.0.0.1:${port}/status`);
    assert.equal(after.status, 200);
    assert.deepEqual(await after.json(), { ok: true, autopilot: {} });
    assert.equal(calls, 2);
  } finally {
    await api.stop();
  }
});

test("non-loopback binding fails regardless of environment", async () => {
  process.env.AP_API_HOST = "0.0.0.0";
  const api = new CommandApi(0, {}, { info() {} }, process.env.AP_API_HOST);
  await assert.rejects(api.start(), /loopback/);
  delete process.env.AP_API_HOST;
});
