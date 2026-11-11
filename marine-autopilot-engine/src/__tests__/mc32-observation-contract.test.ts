import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  MC32_OBSERVATION_VERSION,
  negotiateMc32Observation,
  validateMc32Observation,
} from "@omi/marine-data-contract";
import {
  simulationHeadingObservation,
  simulationObservationDeclaration,
  simulationSpeedObservation,
} from "../sim/mc32-observation.js";
import { SimWorld } from "../sim/sim-world.js";
import { SimSensorSource } from "../sim/sim-sensor-source.js";

test("simulation observation producer follows shared v1 contract through invalid mutations", () => {
  const snapshot = new SimSensorSource(
    new SimWorld({ startLat: 0, startLon: 0 }),
  ).read(1_000_000);
  const identity = { id: "event-1", deviceId: "boat", sourceId: "source" };
  const app = { version: MC32_OBSERVATION_VERSION, capabilities: ["heading"] };
  const declaration = simulationObservationDeclaration(identity);
  const observation = simulationHeadingObservation(snapshot, identity);
  assert.equal(negotiateMc32Observation(app, declaration), null);
  assert.equal(validateMc32Observation(observation), null);
  const mutations = [
    [{ version: "2.0" }, "UNSUPPORTED_VERSION"],
    [{ id: "x".repeat(129) }, "INVALID_ID"],
    [{ sourceId: "" }, "UNKNOWN_SOURCE"],
    [{ unit: "degrees" }, "UNSUPPORTED_UNIT"],
    [{ value: Number.NaN }, "INVALID_VALUE"],
    [{ observedAt: "2026-02-30T00:00:00.000Z" }, "INVALID_TIMESTAMP"],
    [{ extra: true }, "UNKNOWN_FIELD"],
  ] as const;
  for (const [mutation, error] of mutations) {
    assert.equal(
      validateMc32Observation({ ...observation, ...mutation }),
      error,
    );
    assert.equal(
      validateMc32Observation(simulationHeadingObservation(snapshot, identity)),
      null,
    );
  }
  for (const [mutation, error] of [
    [{ versions: ["2.0"] }, "INCOMPATIBLE_VERSION"],
    [{ versions: ["1.0", "bad"] }, "MALFORMED_NEGOTIATION"],
    [{ versions: ["1.0", "1.0"] }, "MALFORMED_NEGOTIATION"],
    [{ capabilities: [] }, "UNKNOWN_CAPABILITY"],
    [{ capabilities: ["speed"] }, "NO_COMMON_CAPABILITY"],
    [{ deviceId: "" }, "MALFORMED_NEGOTIATION"],
  ] as const) {
    assert.equal(
      negotiateMc32Observation(app, { ...declaration, ...mutation }),
      error,
    );
    assert.equal(
      negotiateMc32Observation(app, simulationObservationDeclaration(identity)),
      null,
    );
  }
  assert.throws(
    () =>
      simulationHeadingObservation(snapshot, {
        ...identity,
        deviceId: " ".repeat(129),
      }),
    /INVALID_SIMULATION_OBSERVATION/,
  );
  assert.throws(
    () =>
      simulationHeadingObservation(snapshot, {
        ...identity,
        id: "x".repeat(129),
      }),
    /INVALID_SIMULATION_OBSERVATION/,
  );
  assert.throws(
    () =>
      simulationHeadingObservation(
        { ...snapshot, headingValid: 1 as unknown as boolean },
        identity,
      ),
    /INVALID_SIMULATION_OBSERVATION/,
  );
  assert.equal(
    validateMc32Observation(simulationHeadingObservation(snapshot, identity)),
    null,
  );
});

test("simulation speed producer validates speed over ground and emits metres per second", () => {
  const snapshot = new SimSensorSource(
    new SimWorld({ startLat: 0, startLon: 0 }),
  ).read(1_000_000);
  const identity = { id: "speed-1", deviceId: "boat", sourceId: "source" };
  const valid = { ...snapshot, sogKt: 10 };
  const sample = simulationSpeedObservation(valid, identity);
  assert.equal(sample.kind, "speed");
  assert.equal(sample.unit, "m/s");
  assert.equal(sample.value, (10 * 1852) / 3600);
  assert.equal(validateMc32Observation(sample), null);
  assert.equal(
    negotiateMc32Observation(
      { version: MC32_OBSERVATION_VERSION, capabilities: ["speed"] },
      simulationObservationDeclaration(identity),
    ),
    null,
  );
  for (const mutation of [
    { sogKt: -1 },
    { sogKt: NaN },
    { sogKt: undefined },
    { positionValid: false },
    { positionValid: 1 as unknown as boolean },
  ]) {
    assert.throws(
      () => simulationSpeedObservation({ ...valid, ...mutation }, identity),
      /INVALID_SIMULATION_OBSERVATION/,
    );
    assert.equal(
      validateMc32Observation(simulationSpeedObservation(valid, identity)),
      null,
    );
  }
});
