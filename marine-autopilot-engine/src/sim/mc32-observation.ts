import type { SensorSnapshot } from "../types.js";
import {
  MC32_OBSERVATION_VERSION,
  negotiateMc32Observation,
  validateMc32Observation,
} from "@omi/marine-data-contract";

export function simulationObservationDeclaration(identity: {
  deviceId: string;
  sourceId: string;
}) {
  if (
    !identity ||
    [identity.deviceId, identity.sourceId].some(
      (value) =>
        typeof value !== "string" || !value.trim() || value.length > 128,
    )
  ) {
    throw new Error("INVALID_SIMULATION_IDENTITY");
  }
  const declaration = {
    deviceId: identity.deviceId,
    sourceId: identity.sourceId,
    versions: [MC32_OBSERVATION_VERSION],
    capabilities: ["heading", "speed"],
  };
  if (
    negotiateMc32Observation(
      { version: MC32_OBSERVATION_VERSION, capabilities: ["heading"] },
      declaration,
    )
  )
    throw new Error("INVALID_SIMULATION_IDENTITY");
  return declaration;
}

/** Simulation-only export; identity and authorization are enforced by the receiver. */
export function simulationHeadingObservation(
  snapshot: SensorSnapshot,
  identity: { id: string; deviceId: string; sourceId: string },
) {
  if (
    snapshot.headingValid !== true ||
    !Number.isFinite(snapshot.headingTrueDeg) ||
    snapshot.headingTrueDeg! < 0 ||
    snapshot.headingTrueDeg! >= 360
  )
    throw new Error("INVALID_SIMULATION_OBSERVATION");
  return observation(
    snapshot,
    identity,
    "heading",
    (snapshot.headingTrueDeg! * Math.PI) / 180,
    "rad",
  );
}

/** Simulated speed over ground, converted from knots to metres per second. */
export function simulationSpeedObservation(
  snapshot: SensorSnapshot,
  identity: { id: string; deviceId: string; sourceId: string },
) {
  if (
    snapshot.positionValid !== true ||
    !Number.isFinite(snapshot.sogKt) ||
    snapshot.sogKt! < 0
  )
    throw new Error("INVALID_SIMULATION_OBSERVATION");
  return observation(
    snapshot,
    identity,
    "speed",
    (snapshot.sogKt! * 1852) / 3600,
    "m/s",
  );
}

function observation(
  snapshot: SensorSnapshot,
  identity: { id: string; deviceId: string; sourceId: string },
  kind: "heading" | "speed",
  value: number,
  unit: "rad" | "m/s",
) {
  if (
    !Number.isSafeInteger(snapshot.nowMs) ||
    Math.abs(snapshot.nowMs) > 8.64e15 ||
    !identity ||
    [identity.id, identity.deviceId, identity.sourceId].some(
      (value) => typeof value !== "string" || !value.trim(),
    )
  ) {
    throw new Error("INVALID_SIMULATION_OBSERVATION");
  }
  const observedAt = new Date(snapshot.nowMs).toISOString();
  if (!/^\d{4}-/.test(observedAt)) {
    throw new Error("INVALID_SIMULATION_OBSERVATION");
  }
  const sample = {
    version: MC32_OBSERVATION_VERSION,
    id: identity.id,
    deviceId: identity.deviceId,
    sourceId: identity.sourceId,
    kind,
    value,
    unit,
    observedAt,
  };
  if (validateMc32Observation(sample))
    throw new Error("INVALID_SIMULATION_OBSERVATION");
  return sample;
}
