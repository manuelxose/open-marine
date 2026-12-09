import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryStore } from "../../src/persistence/memory-store.js";
import { RunManager } from "../../src/runtime/run-manager.js";
import { SimulationApiServer } from "../../src/api/server.js";
import { getPresetScenario } from "../../src/scenarios/presets.js";

test("SimulationApiServer exposes compatible API v2 scenario and run endpoints", async () => {
  const store = new MemoryStore();
  const scenario = getPresetScenario("full-sensor");
  assert.ok(scenario);
  store.saveScenario(scenario);
  const runManager = new RunManager(store);
  const server = new SimulationApiServer({ port: 0, host: "127.0.0.1", store, runManager });
  const { port } = await server.start();
  try {
    const base = `http://127.0.0.1:${port}`;
    const scenarios = await getJson<unknown[]>(`${base}/api/v2/scenarios`);
    assert.equal(scenarios.length, 1);
    const arm = await postJson<{ token: string }>(`${base}/api/v2/arm`, {});
    assert.ok(arm.token);
    // No mode in the request: a data scenario runs without any autopilot configured.
    const run = await postJson<{ id: string; status: string; mode: string; parameters: Record<string, unknown> }>(`${base}/api/v2/runs`, {
      scenarioId: "full-sensor",
      armToken: arm.token,
      parameters: {},
      speed: 1,
      seed: 42,
    });
    assert.equal(run.status, "running");
    assert.equal(run.mode, "data");
    assert.equal(run.parameters["depthM"], 18, "omitted parameters take the scenario defaults");
    const samples = await getJson<unknown[]>(`${base}/api/v2/runs/${run.id}/samples?maxPoints=5`);
    assert.ok(Array.isArray(samples));
    const report = await fetch(`${base}/api/v2/runs/${run.id}/report?format=json`);
    assert.equal(report.ok, true);
    await postJson(`${base}/api/v2/runs/${run.id}/abort`, {});
    const cleared = await deleteJson<{ deletedRuns: number }>(`${base}/api/v2/runs`);
    assert.equal(cleared.deletedRuns, 1);
    const runs = await getJson<unknown[]>(`${base}/api/v2/runs`);
    assert.equal(runs.length, 0);
  } finally {
    runManager.shutdown();
    await server.stop();
  }
});

test("a closed-loop scenario without an autopilot is a 409, with or without an explicit mode", async () => {
  const store = new MemoryStore();
  const scenario = getPresetScenario("env-wind");
  assert.ok(scenario);
  store.saveScenario(scenario);
  const runManager = new RunManager(store);
  const server = new SimulationApiServer({ port: 0, host: "127.0.0.1", store, runManager });
  const { port } = await server.start();
  try {
    const base = `http://127.0.0.1:${port}`;
    const arm = await postJson<{ token: string }>(`${base}/api/v2/arm`, {});
    const response = await fetch(`${base}/api/v2/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenarioId: "env-wind",
        armToken: arm.token,
        parameters: {},
        mode: "closed-loop",
      }),
    });
    const body = await response.json() as { error?: string };
    assert.equal(response.status, 409);
    assert.equal(body.error, "closed-loop-unavailable");
    const implicit = await fetch(`${base}/api/v2/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenarioId: "env-wind", armToken: (await postJson<{ token: string }>(`${base}/api/v2/arm`, {})).token, parameters: {} }),
    });
    assert.equal(implicit.status, 409, "env-wind is closed-loop, so the default mode needs the autopilot");
  } finally {
    runManager.shutdown();
    await server.stop();
  }
});

const getJson = async <T>(url: string): Promise<T> => {
  const response = await fetch(url);
  const body = await response.text();
  assert.equal(response.ok, true, body);
  return JSON.parse(body) as T;
};

const postJson = async <T>(url: string, body: unknown): Promise<T> => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  assert.equal(response.ok, true, text);
  return JSON.parse(text) as T;
};

const deleteJson = async <T>(url: string): Promise<T> => {
  const response = await fetch(url, { method: "DELETE" });
  const text = await response.text();
  assert.equal(response.ok, true, text);
  return JSON.parse(text) as T;
};
