import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  validateMc32Observation,
  negotiateMc32Observation,
} from "@omi/marine-data-contract";
import { pathToFileURL } from "node:url";
import { SimWorld } from "../marine-autopilot-engine/src/sim/sim-world.js";
import { SimSensorSource } from "../marine-autopilot-engine/src/sim/sim-sensor-source.js";
import {
  simulationHeadingObservation,
  simulationSpeedObservation,
  simulationObservationDeclaration,
} from "../marine-autopilot-engine/src/sim/mc32-observation.js";

test("simulated Open Marine heading crosses the authenticated Embarcarte test boundary", async () => {
  const root = process.env.MC32_EMBARCARTE_PATH;
  assert.ok(root, "MC32_EMBARCARTE_PATH must point to the Embarcarte checkout");
  const { createTestIngestion } = await import(
    pathToFileURL(resolve(root, "scripts/mc32-test-ingestion.mjs")).href
  );
  const { fixtureIdentityKeys, issueFixtureCredential } = await import(
    pathToFileURL(resolve(root, "scripts/mc32-identity-fixture.mjs")).href
  );
  const dir = mkdtempSync(join(tmpdir(), "mc32-cross-repo-"));
  let now = Date.parse("2026-01-01T00:00:01.000Z");
  const databasePath = join(dir, "events.sqlite");
  const service = createTestIngestion(
    databasePath,
    [
      {
        principal: "sim",
        deviceId: "boat",
        sourceId: "sim",
        kind: "heading",
        capability: "observe",
      },
      {
        principal: "sim",
        deviceId: "boat",
        sourceId: "sim",
        kind: "speed",
        capability: "observe",
      },
    ],
    () => now,
    { validateMc32Observation, negotiateMc32Observation },
    fixtureIdentityKeys,
  );
  try {
    const source = new SimSensorSource(
      new SimWorld({ startLat: 0, startLon: 0 }),
    );
    const snapshot = source.read(now - 1);
    const identity = { id: "event-1", deviceId: "boat", sourceId: "sim" };
    const sample = simulationHeadingObservation(snapshot, identity);
    const app = { version: "1.0", capabilities: ["heading"] };
    const device = simulationObservationDeclaration(identity);
    const token = issueFixtureCredential(service, "sim", now + 10_000);
    for (const versions of [
      ["1.0", "invalid"],
      ["1.0", "1.0"],
    ]) {
      assert.equal(
        service.negotiate(token, app, { ...device, versions }).error,
        "MALFORMED_NEGOTIATION",
      );
      assert.ok(service.negotiate(token, app, device).session);
    }
    assert.equal(
      service.negotiate(token, { ...app, version: "2.0" }, device).error,
      "INCOMPATIBLE_VERSION",
    );
    assert.equal(
      service.negotiate(token, app, { ...device, versions: ["2.0"] }).error,
      "INCOMPATIBLE_VERSION",
    );
    assert.throws(() =>
      simulationObservationDeclaration({ ...identity, sourceId: "" }),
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
    const otherToken = issueFixtureCredential(service, "sim", now + 10_000);
    const otherSession = service.negotiate(otherToken, app, device).session;
    assert.ok(otherSession);
    assert.equal(service.admit(otherToken, sample, session), "INVALID_SESSION");
    assert.deepEqual(service.readHeading(otherToken, session), {
      error: "INVALID_SESSION",
    });
    assert.equal(
      service.negotiate(token, app, { ...device, capabilities: [] }).error,
      "UNKNOWN_CAPABILITY",
    );
    assert.equal(
      service.admit(token, { ...sample, version: "2.0" }, session),
      "UNSUPPORTED_VERSION",
    );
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
      service.admit(token, { ...sample, id: "x".repeat(129) }, session),
      "INVALID_ID",
    );
    assert.throws(
      () =>
        simulationHeadingObservation(snapshot, {
          ...identity,
          id: "x".repeat(129),
        }),
      /INVALID_SIMULATION_OBSERVATION/,
    );
    assert.equal(
      service.admit(
        token,
        { ...sample, observedAt: new Date(now - 60_001).toISOString() },
        session,
      ),
      "STALE",
    );
    assert.deepEqual(service.readHeading("forged", session), {
      error: "INVALID_CREDENTIAL",
    });
    assert.equal(service.readHeading(token, session).heading, null);
    assert.deepEqual(service.readHeading(token, "forged"), {
      error: "INVALID_SESSION",
    });
    assert.equal(service.admit(token, sample, session), "ADMITTED");
    const heading = service.readHeading(token, session).heading;
    assert.ok(Math.abs(heading.degrees - snapshot.headingTrueDeg!) < 1e-9);
    assert.equal(heading.observedAt, sample.observedAt);
    assert.equal(service.admit(token, sample, session), "DUPLICATE");
    assert.equal(service.admit(otherToken, sample, otherSession), "DUPLICATE");
    assert.deepEqual(service.readHeading(token, session).heading, heading);
    const database = new DatabaseSync(databasePath, { readOnly: true });
    try {
      const effects = database
        .prepare("SELECT observation FROM processed_observations")
        .all();
      assert.equal(effects.length, 1);
      assert.deepEqual(JSON.parse(effects[0].observation as string), sample);
    } finally {
      database.close();
    }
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
    const speedSession = service.negotiate(
      token,
      { version: "1.0", capabilities: ["speed"] },
      device,
    ).session;
    assert.ok(speedSession);
    const speed = simulationSpeedObservation(snapshot, {
      ...identity,
      id: "speed-1",
    });
    assert.equal(
      service.admit(token, { ...speed, unit: "kn" }, speedSession),
      "UNSUPPORTED_UNIT",
    );
    assert.equal(service.admit(token, speed, speedSession), "ADMITTED");
    assert.equal(
      service.readSpeed(token, speedSession).speed.metersPerSecond,
      speed.value,
    );
    assert.equal(service.admit(token, speed, speedSession), "DUPLICATE");
    assert.equal(
      service.readSpeed(token, session).error,
      "UNSUPPORTED_CAPABILITY",
    );
    const mutations: Array<
      [string, (observation: typeof sample) => object, string]
    > = [
      [
        "device substitution",
        (s) => ({ ...s, deviceId: "other" }),
        "IDENTITY_MISMATCH",
      ],
      [
        "source substitution",
        (s) => ({ ...s, sourceId: "other" }),
        "IDENTITY_MISMATCH",
      ],
      [
        "unsupported version",
        (s) => ({ ...s, version: "2.0" }),
        "UNSUPPORTED_VERSION",
      ],
      [
        "unsupported capability",
        (s) => ({ ...s, kind: "speed" }),
        "UNSUPPORTED_CAPABILITY",
      ],
      ["missing unit", ({ unit: _unit, ...s }) => s, "MISSING_FIELD"],
      ["unsupported unit", (s) => ({ ...s, unit: "deg" }), "UNSUPPORTED_UNIT"],
      [
        "future timestamp",
        (s) => ({ ...s, observedAt: new Date(now + 1).toISOString() }),
        "FUTURE",
      ],
      [
        "stale timestamp",
        (s) => ({ ...s, observedAt: new Date(now - 60_001).toISOString() }),
        "STALE",
      ],
    ];
    for (const [name, mutate, reason] of mutations) {
      now += 1;
      const baseline = simulationHeadingObservation(source.read(now), {
        ...identity,
        id: `mutation-${name}`,
      });
      const before = service.readHeading(token, session).heading;
      assert.equal(
        service.admit(token, mutate(baseline), session),
        reason,
        name,
      );
      assert.deepEqual(
        service.readHeading(token, session).heading,
        before,
        name,
      );
      assert.equal(service.admit(token, baseline, session), "ADMITTED", name);
      assert.equal(
        service.readHeading(token, session).heading.observedAt,
        baseline.observedAt,
        name,
      );
    }
    const rejectedAuthentication: Array<[string, string, string, string]> = [
      ["forged credential", "forged", session, "INVALID_CREDENTIAL"],
      ["forged session", token, "forged", "INVALID_SESSION"],
      ["session substitution", otherToken, session, "INVALID_SESSION"],
      ["capability escalation", token, speedSession, "UNSUPPORTED_CAPABILITY"],
    ];
    const revoked = issueFixtureCredential(service, "sim", now + 1000);
    const revokedSession = service.negotiate(revoked, app, device).session;
    assert.ok(revokedSession);
    const expired = issueFixtureCredential(service, "sim", now + 1);
    const expiredSession = service.negotiate(expired, app, device).session;
    assert.ok(expiredSession);
    service.revoke(revoked);
    now += 2;
    rejectedAuthentication.push([
      "expired credential",
      expired,
      expiredSession,
      "EXPIRED_CREDENTIAL",
    ]);
    rejectedAuthentication.push([
      "revoked credential",
      revoked,
      revokedSession,
      "REVOKED",
    ]);
    for (const [
      name,
      credential,
      candidateSession,
      reason,
    ] of rejectedAuthentication) {
      now += 1;
      const sample = simulationHeadingObservation(source.read(now), {
        ...identity,
        id: `authorization-${name}`,
      });
      const before = service.readHeading(token, session).heading;
      assert.equal(
        service.admit(credential, sample, candidateSession),
        reason,
        name,
      );
      assert.deepEqual(
        service.readHeading(token, session).heading,
        before,
        name,
      );
      assert.equal(service.admit(token, sample, session), "ADMITTED", name);
      assert.equal(
        service.readHeading(token, session).heading.observedAt,
        sample.observedAt,
        name,
      );
    }
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
