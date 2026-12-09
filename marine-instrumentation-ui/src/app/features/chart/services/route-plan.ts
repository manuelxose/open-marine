import { bearingDistanceNm } from '../../../core/calculations/navigation';
import { marineValue, type MarinePoint } from '../../../data-access/weather/weather-api.service';
import type { RoutePlan } from './route.service';

const HOUR_MS = 3_600_000;
const MIN_UNDERWAY_KNOTS = 0.5;

export interface PlannedLeg {
  bearingDeg: number;
  distanceNm: number;
  /** Arrival at the leg's end. */
  etaMs: number;
  /** Middle of the leg in place and time: where its weather is sampled. */
  mid: { lat: number; lon: number };
  midMs: number;
}

/**
 * When each leg is sailed. A future departure uses the planned speed; otherwise the boat leaves now,
 * at its SOG when under way, else at the planned speed.
 */
export const planRouteLegs = (
  waypoints: ReadonlyArray<{ lat: number; lon: number }>,
  sogKnots: number | null,
  plan: RoutePlan,
  nowMs: number,
): { speedKnots: number; usingSog: boolean; startMs: number; legs: PlannedLeg[] } => {
  const departure = plan.departure ? Date.parse(plan.departure) : Number.NaN;
  const future = Number.isFinite(departure) && departure > nowMs;
  const usingSog = !future && sogKnots !== null && sogKnots >= MIN_UNDERWAY_KNOTS;
  const speedKnots = usingSog ? sogKnots : plan.speedKn;
  const startMs = future ? departure : nowMs;
  let at = startMs;
  const legs = waypoints.slice(0, -1).map((from, index) => {
    const to = waypoints[index + 1]!;
    const nav = bearingDistanceNm({ lat: from.lat, lon: from.lon }, { lat: to.lat, lon: to.lon });
    const legMs = (nav.distanceNm / speedKnots) * HOUR_MS;
    const midMs = at + legMs / 2;
    at += legMs;
    // shortcut: lat/lon average as the midpoint, fine for coastal legs; use a great-circle midpoint for ocean legs.
    return { bearingDeg: nav.bearingDeg, distanceNm: nav.distanceNm, etaMs: at, mid: { lat: (from.lat + to.lat) / 2, lon: (from.lon + to.lon) / 2 }, midMs };
  });
  return { speedKnots, usingSog, startMs, legs };
};

/** Same route and leg times to the quarter hour → same weather request. */
export const routeWeatherKey = (waypoints: ReadonlyArray<{ lat: number; lon: number }>, legs: PlannedLeg[]): string =>
  `${waypoints.map((wp) => `${wp.lat},${wp.lon}`).join(';')}|${legs.map((leg) => Math.round(leg.midMs / 900_000)).join(',')}`;

export interface LegWeather {
  time: string;
  windKnots: number | null;
  windFrom: number | null;
  gustKnots: number | null;
  waveHeightM: number | null;
}

const toKnots = (mps: number | null) => (mps === null ? null : mps * 1.943844);

export const legWeather = (point: MarinePoint): LegWeather => ({
  time: point.time,
  windKnots: toKnots(marineValue(point.wind, 'speed')),
  windFrom: marineValue(point.wind, 'directionFrom'),
  gustKnots: toKnots(marineValue(point.wind, 'gust')),
  waveHeightM: marineValue(point.waves, 'significantHeight'),
});
