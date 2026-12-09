/** Isochrone weather routing: polar + wind (+ current) over time, avoiding land. Pure; data comes in through callbacks. */

export interface Polar {
  /** True wind angles in degrees, ascending; angles below the first are the no-go zone. */
  twa: number[];
  /** True wind speeds in knots, ascending. */
  tws: number[];
  /** Boat speed in knots, speeds[twsIndex][twaIndex]. */
  speeds: number[][];
}

export interface StepConditions {
  /** True wind at a point, knots and direction it blows from; null = no data there. */
  wind(lat: number, lon: number): { speedKn: number; fromDeg: number } | null;
  /** Surface current at a point as east/north knots; null = none or no data. */
  current(lat: number, lon: number): { eastKn: number; northKn: number } | null;
}

export interface RouteRequest {
  start: { lat: number; lon: number };
  end: { lat: number; lon: number };
  departureMs: number;
  stepMs: number;
  maxSteps: number;
  headingStepDeg: number;
  polar: Polar;
  conditionsAt(ms: number): Promise<StepConditions>;
  segmentIsWater(a: [number, number], b: [number, number]): boolean;
}

export interface RoutePoint {
  lat: number;
  lon: number;
  timeMs: number;
  /** Values on the leg that ends here (null at the start). */
  headingDeg: number | null;
  twsKn: number | null;
  twaDeg: number | null;
  boatSpeedKn: number | null;
  sogKn: number | null;
}

export interface RouteResult {
  reached: boolean;
  track: RoutePoint[];
  isochrones: Array<{ timeMs: number; coordinates: Array<[number, number]> }>;
}

const EARTH_NM = 3440.065;
const RAD = Math.PI / 180;

export const distanceNm = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number => {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_NM * Math.asin(Math.min(1, Math.sqrt(h)));
};

export const bearingDeg = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number => {
  const y = Math.sin((b.lon - a.lon) * RAD) * Math.cos(b.lat * RAD);
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lon - a.lon) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
};

/** Flat-earth step, fine for the ≤ 1 h legs the router takes. */
const move = (p: { lat: number; lon: number }, eastNm: number, northNm: number) => ({
  lat: p.lat + northNm / 60,
  lon: p.lon + eastNm / (60 * Math.cos(p.lat * RAD)),
});

const bracket = (values: number[], x: number): [number, number, number] => {
  if (x <= values[0]!) return [0, 0, 0];
  const last = values.length - 1;
  if (x >= values[last]!) return [last, last, 0];
  const i = values.findIndex((v) => v > x) - 1;
  return [i, i + 1, (x - values[i]!) / (values[i + 1]! - values[i]!)];
};

/** Bilinear polar lookup; symmetric in TWA, 0 in the no-go zone, linear to 0 kn below the lowest TWS. */
export const polarSpeed = (polar: Polar, twsKn: number, twaDeg: number): number => {
  const twa = Math.abs(((twaDeg + 540) % 360) - 180);
  if (twa < polar.twa[0]!) return 0;
  const lowWind = twsKn < polar.tws[0]! ? Math.max(0, twsKn / polar.tws[0]!) : 1;
  const [i0, i1, ti] = bracket(polar.tws, twsKn);
  const [j0, j1, tj] = bracket(polar.twa, twa);
  const row = (i: number) => polar.speeds[i]![j0]! + (polar.speeds[i]![j1]! - polar.speeds[i]![j0]!) * tj;
  return (row(i0) + (row(i1) - row(i0)) * ti) * lowWind;
};

export const validatePolar = (value: unknown): Polar | null => {
  const { twa, tws, speeds } = (value ?? {}) as Partial<Polar>;
  const ascending = (xs: unknown): xs is number[] => Array.isArray(xs) && xs.length >= 2 && xs.length <= 100
    && xs.every((x, i) => Number.isFinite(x) && (i === 0 || (x as number) > (xs[i - 1] as number)));
  if (!ascending(twa) || !ascending(tws) || twa[0]! < 0 || twa[twa.length - 1]! > 180 || tws[0]! < 0) return null;
  if (!Array.isArray(speeds) || speeds.length !== tws.length) return null;
  const ok = speeds.every((row) => Array.isArray(row) && row.length === twa.length && row.every((s) => Number.isFinite(s) && s >= 0 && s <= 60));
  if (!ok) return null;
  // Many .pol files start with a TWA 0 row of zeros: drop all-zero angles so the no-go zone is the first sailable one.
  const keep = twa.map((_, j) => speeds.some((row) => row[j]! > 0));
  if (keep.filter(Boolean).length < 2) return null;
  return { twa: twa.filter((_, j) => keep[j]), tws, speeds: speeds.map((row) => row.filter((_, j) => keep[j])) };
};

interface Node extends RoutePoint {
  parent: Node | null;
}

/**
 * Expands a front of positions every step over a fan of headings, keeps the farthest point in each bearing
 * sector from the start, and stops at the first step where some node can reach the destination.
 */
export const routeIsochrones = async (request: RouteRequest): Promise<RouteResult> => {
  const { start, end, stepMs, polar } = request;
  const sectorDeg = request.headingStepDeg / 2;
  const startNode: Node = { ...start, timeMs: request.departureMs, headingDeg: null, twsKn: null, twaDeg: null, boatSpeedKn: null, sogKn: null, parent: null };
  let front: Node[] = [startNode];
  const isochrones: RouteResult['isochrones'] = [];
  const stepHours = stepMs / 3_600_000;
  const totalNm = distanceNm(start, end);

  const leg = (from: Node, heading: number, conditions: StepConditions) => {
    const wind = conditions.wind(from.lat, from.lon);
    if (!wind) return null;
    const twa = ((heading - wind.fromDeg + 540) % 360) - 180;
    const boatSpeed = polarSpeed(polar, wind.speedKn, twa);
    if (boatSpeed <= 0) return null;
    const current = conditions.current(from.lat, from.lon);
    const east = boatSpeed * Math.sin(heading * RAD) + (current?.eastKn ?? 0);
    const north = boatSpeed * Math.cos(heading * RAD) + (current?.northKn ?? 0);
    return { twsKn: wind.speedKn, twaDeg: Math.abs(twa), boatSpeedKn: boatSpeed, east, north, sog: Math.hypot(east, north) };
  };

  for (let step = 0; step < request.maxSteps; step += 1) {
    const t0 = request.departureMs + step * stepMs;
    const conditions = await request.conditionsAt(t0);

    // Arrival: from any node, steer straight for the destination if it is within this step.
    let best: Node | null = null;
    for (const node of front) {
      const remaining = distanceNm(node, end);
      const heading = bearingDeg(node, end);
      const v = leg(node, heading, conditions);
      if (!v) continue;
      // Speed made good towards the destination, current included.
      const towards = v.east * Math.sin(heading * RAD) + v.north * Math.cos(heading * RAD);
      if (towards <= 0 || remaining > towards * stepHours) continue;
      if (!request.segmentIsWater([node.lon, node.lat], [end.lon, end.lat])) continue;
      const timeMs = t0 + (remaining / towards) * 3_600_000;
      if (!best || timeMs < best.timeMs) {
        best = { ...end, timeMs, headingDeg: heading, twsKn: v.twsKn, twaDeg: v.twaDeg, boatSpeedKn: v.boatSpeedKn, sogKn: towards, parent: node };
      }
    }
    if (best) return { reached: true, track: backtrack(best), isochrones };

    const sectors = new Map<number, { node: Node; reach: number }>();
    for (const node of front) {
      for (let heading = 0; heading < 360; heading += request.headingStepDeg) {
        const v = leg(node, heading, conditions);
        if (!v) continue;
        const next = move(node, v.east * stepHours, v.north * stepHours);
        if (!request.segmentIsWater([node.lon, node.lat], [next.lon, next.lat])) continue;
        // Past the destination's range counts as going back, so the front cannot run beyond a sheltered destination.
        const fromStart = distanceNm(start, next);
        const reach = fromStart <= totalNm ? fromStart : 2 * totalNm - fromStart;
        const sector = Math.floor(bearingDeg(start, next) / sectorDeg);
        const kept = sectors.get(sector);
        if (kept && kept.reach >= reach) continue;
        sectors.set(sector, {
          reach,
          node: { ...next, timeMs: t0 + stepMs, headingDeg: heading, twsKn: v.twsKn, twaDeg: v.twaDeg, boatSpeedKn: v.boatSpeedKn, sogKn: v.sog, parent: node },
        });
      }
    }
    const next = [...sectors.entries()].sort(([a], [b]) => a - b).map(([, { node }]) => node);
    // No way forward (calm, no wind data, boxed in): stop and keep the last front.
    if (next.length === 0) break;
    front = next;
    isochrones.push({ timeMs: t0 + stepMs, coordinates: front.map((node) => [node.lon, node.lat]) });
  }
  // Not reached: the track to the node that got closest, so the user sees how far the boat gets.
  const closest = front.reduce((a, b) => (distanceNm(a, end) <= distanceNm(b, end) ? a : b));
  return { reached: false, track: backtrack(closest), isochrones };
};

const backtrack = (node: Node): RoutePoint[] => {
  const track: RoutePoint[] = [];
  for (let n: Node | null = node; n; n = n.parent) {
    const { parent: _parent, ...point } = n;
    void _parent;
    track.unshift(point);
  }
  return track;
};

/** Distance of p from the segment a→b, in NM (flat-earth, fine for a few miles). */
const offTrackNm = (p: RoutePoint, a: RoutePoint, b: RoutePoint): number => {
  const k = Math.cos(a.lat * RAD) * 60;
  const [bx, by, px, py] = [(b.lon - a.lon) * k, (b.lat - a.lat) * 60, (p.lon - a.lon) * k, (p.lat - a.lat) * 60];
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by || 1)));
  return Math.hypot(px - t * bx, py - t * by);
};

/**
 * Waypoints for the route: from each kept point, jump to the farthest later point whose straight leg is
 * water and stays within `toleranceNm` of the track. Tacks stay; small gybes and wiggles go.
 */
export const simplifyTrack = (
  track: RoutePoint[],
  segmentIsWater: (a: [number, number], b: [number, number]) => boolean = () => true,
  toleranceNm = 0.25,
): RoutePoint[] => {
  if (track.length <= 2) return track;
  const kept = [track[0]!];
  let i = 0;
  while (i < track.length - 1) {
    let j = track.length - 1;
    for (; j > i + 1; j -= 1) {
      const [a, b] = [track[i]!, track[j]!];
      if (!segmentIsWater([a.lon, a.lat], [b.lon, b.lat])) continue;
      if (track.slice(i + 1, j).every((p) => offTrackNm(p, a, b) <= toleranceNm)) break;
    }
    kept.push(track[j]!);
    i = j;
  }
  return kept;
};
