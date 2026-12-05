export const UNITS = {
  angle: "rad",
  speed: "m/s",
  depth: "m",
  voltage: "V",
  current: "A",
} as const;

export const KNOTS_TO_METERS_PER_SECOND = 0.514444;

export const degToRad = (degrees: number): number => {
  return (degrees * Math.PI) / 180;
};

export const radToDeg = (radians: number): number => {
  return (radians * 180) / Math.PI;
};

export const knotsToMetersPerSecond = (knots: number): number => {
  return knots * KNOTS_TO_METERS_PER_SECOND;
};

export const metersPerSecondToKnots = (metersPerSecond: number): number => {
  return metersPerSecond / KNOTS_TO_METERS_PER_SECOND;
};
