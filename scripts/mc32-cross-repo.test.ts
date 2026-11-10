import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { SimWorld } from "../marine-autopilot-engine/src/sim/sim-world.js";
import { SimSensorSource } from "../marine-autopilot-engine/src/sim/sim-sensor-source.js";
import { simulationHeadingObservation } from "../marine-autopilot-engine/src/sim/mc32-observation.js";

test("simulated Open Marine heading crosses the authenticated Embarcarte test boundary", async () => {
  const root = process.env.MC32_EMBARCARTE_PATH;
  assert.ok(root, "MC32_EMBARCARTE_PATH must point to the Embarcarte checkout");
  const { createTestIngestion } = await import(
    pathToFileURL(resolve(root, "scripts/mc32-test-ingestion.mjs")).href
  );
  const dir = mkdtempSync(join(tmpdir(), "mc32-cross-repo-"));
  const now = Date.parse("2026-01-01T00:00:01.000Z");
  const service = createTestIngestion(
    join(dir, "events.sqlite"),
    [
      {
        principal: "sim",
        deviceId: "boat",
        sourceId: "sim",
        kind: "heading",
        capability: "observe",
      },
    ],
    () => now,
  );
  try {
    const source = new SimSensorSource(
      new SimWorld({ startLat: 0, startLon: 0 }),
    );
    const snapshot = source.read(now - 1);
    const identity = { id: "event-1", deviceId: "boat", sourceId: "sim" };
    const sample = simulationHeadingObservation(snapshot, identity);
    const app = { version: "1.0", capabilities: ["heading"] };
    const device = {
      deviceId: "boat",
      sourceId: "sim",
      versions: ["1.0"],
      capabilities: ["heading"],
    };
    const token = service.issue("sim", now + 10_000);
    assert.equal(
      service.negotiate(token, { ...app, version: "2.0" }, device).error,
      "INCOMPATIBLE_VERSION",
    );
    assert.equal(
      service.negotiate(token, app, { ...device, deviceId: "other" }).error,
      "UNAUTHORIZED",
    );
    assert.equal(
      service.negotiate(token, app, { ...device, sourceId: "other" }).error,
      "UNAUTHORIZED",
    );
    assert.equal(
      service.negotiate("forged", app, device).error,
      "INVALID_CREDENTIAL",
    );
    const { session } = service.negotiate(token, app, device);
    assert.equal(
      service.admit(token, { ...sample, sourceId: "other" }, session),
      "IDENTITY_MISMATCH",
    );
    assert.equal(
      service.admit(token, { ...sample, kind: "speed" }, session),
      "UNSUPPORTED_CAPABILITY",
    );
    assert.equal(
      service.admit(token, { ...sample, value: NaN }, session),
      "INVALID_VALUE",
    );
    assert.equal(
      service.admit(
        token,
        { ...sample, observedAt: new Date(now - 60_001).toISOString() },
        session,
      ),
      "STALE",
    );
    assert.equal(service.admit(token, sample, session), "ADMITTED");
    assert.equal(service.admit(token, sample, session), "DUPLICATE");
    assert.throws(() =>
      simulationHeadingObservation(
        { ...snapshot, headingValid: false },
        identity,
      ),
    );
    assert.throws(() =>
      simulationHeadingObservation(
        { ...snapshot, nowMs: 253402300800000 },
        identity,
      ),
    );
    const next = { ...identity, id: "event-2" };
    assert.equal(
      service.admit(
        token,
        simulationHeadingObservation(source.read(now + 1), next),
        session,
      ),
      "FUTURE",
    );
    assert.equal(
      service.admit(
        token,
        simulationHeadingObservation(source.read(now), next),
        session,
      ),
      "ADMITTED",
    );
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
