/** Upper limit of each Beaufort force from 0 to 11, in m/s (WMO scale). */
const BEAUFORT_LIMITS = [0.3, 1.6, 3.4, 5.5, 8, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];

export function beaufort(windMps: number): number {
  return BEAUFORT_LIMITS.filter((limit) => windMps >= limit).length;
}

/** Magnus formula. Kelvin and ratio 0-1 in, kelvin out. */
export function dewPoint(airKelvin: number, humidity: number): number | null {
  if (humidity <= 0) return null;
  const celsius = airKelvin - 273.15;
  const gamma = Math.log(Math.min(1, humidity)) + (17.62 * celsius) / (243.12 + celsius);
  return (243.12 * gamma) / (17.62 - gamma) + 273.15;
}

/** Beyond this the estimate means the boat is stalled, not sliding. */
const MAX_LEEWAY_RAD = (20 * Math.PI) / 180;

/**
 * Leeway = K · heel / speed² (heel in degrees, speed in knots), towards the side the boat heels to.
 * K is the boat's own factor; 0 turns the estimate off. Radians and m/s in, radians out, starboard positive.
 */
export function estimateLeeway(factor: number, rollRad: number, stwMps: number): number | null {
  const knots = stwMps / 0.514444;
  if (!(factor > 0) || knots < 1) return null;
  const leeway = (factor * rollRad) / (knots * knots);
  return Math.max(-MAX_LEEWAY_RAD, Math.min(MAX_LEEWAY_RAD, leeway));
}

/**
 * Current as the difference between motion over ground (SOG, COG) and through the water (STW along the
 * heading plus leeway, starboard positive). Without leeway data the boat is taken to go where it points.
 */
export function currentSetDrift([sog = 0, cog = 0, stw = 0, heading = 0, leeway = 0]: number[]): { set: number; drift: number } {
  const north = sog * Math.cos(cog) - stw * Math.cos(heading + leeway);
  const east = sog * Math.sin(cog) - stw * Math.sin(heading + leeway);
  return { set: (Math.atan2(east, north) + 2 * Math.PI) % (2 * Math.PI), drift: Math.hypot(north, east) };
}
