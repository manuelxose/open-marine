import type { SensorSnapshot } from "../types.js";

const OBSERVATION_VERSION = "1.0";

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
  return {
    deviceId: identity.deviceId,
    sourceId: identity.sourceId,
    versions: [OBSERVATION_VERSION],
    capabilities: ["heading"],
  };
}

/** Simulation-only export; identity and authorization are enforced by the receiver. */
export function simulationHeadingObservation(
  snapshot: SensorSnapshot,
  identity: { id: string; deviceId: string; sourceId: string },
) {
  if (
    !snapshot.headingValid ||
    !Number.isFinite(snapshot.headingTrueDeg) ||
    snapshot.headingTrueDeg! < 0 ||
    snapshot.headingTrueDeg! >= 360 ||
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
  return {
    version: OBSERVATION_VERSION,
    id: identity.id,
    deviceId: identity.deviceId,
    sourceId: identity.sourceId,
    kind: "heading",
    value: (snapshot.headingTrueDeg! * Math.PI) / 180,
    unit: "rad",
    observedAt,
  };
}
