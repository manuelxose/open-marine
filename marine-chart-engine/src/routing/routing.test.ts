import assert from 'node:assert/strict';
import test from 'node:test';
import type { MultiPolygon } from 'polygon-clipping';
import { distanceNm, polarSpeed, routeIsochrones, simplifyTrack, validatePolar, type Polar, type RouteRequest } from './isochrone-router.js';
import { rasterizeWater } from './water-grid.js';

// Simple cruiser: no-go under 40°, best on a beam reach.
const polar: Polar = {
  twa: [40, 60, 90, 120, 150, 180],
  tws: [6, 12, 20],
  speeds: [
    [3, 4, 4.5, 4, 3.5, 3],
    [5, 6, 6.5, 6, 5.5, 5],
    [6, 7, 7.5, 7.5, 7, 6],
  ],
};
const open = () => true;
const steady = (fromDeg: number, speedKn = 12, current: { eastKn: number; northKn: number } | null = null) =>
  async () => ({ wind: () => ({ speedKn, fromDeg }), current: () => current });
const base = (overrides: Partial<RouteRequest>): RouteRequest => ({
  start: { lat: 42, lon: -9.5 },
  end: { lat: 42, lon: -9.2 },
  departureMs: Date.parse('2026-12-10T08:00:00Z'),
  stepMs: 15 * 60_000,
  maxSteps: 200,
  headingStepDeg: 5,
  polar,
  conditionsAt: steady(0),
  segmentIsWater: open,
  ...overrides,
});

test('polarSpeed: no-go zone, symmetry, bilinear and light air', () => {
  assert.equal(polarSpeed(polar, 12, 30), 0);
  assert.equal(polarSpeed(polar, 12, 90), 6.5);
  assert.equal(polarSpeed(polar, 12, -90), 6.5);
  assert.equal(polarSpeed(polar, 16, 90), 7);
  assert.equal(polarSpeed(polar, 3, 90), 2.25);
  assert.equal(polarSpeed(polar, 30, 90), 7.5);
  assert.ok(validatePolar(polar));
  assert.equal(validatePolar({ ...polar, twa: [60, 40] }), null);
  assert.equal(validatePolar({ ...polar, speeds: [[1]] }), null);
  const withZeroRow = validatePolar({ twa: [0, 40, 90], tws: [6, 12], speeds: [[0, 3, 4.5], [0, 5, 6.5]] });
  assert.deepEqual(withZeroRow, { twa: [40, 90], tws: [6, 12], speeds: [[3, 4.5], [5, 6.5]] });
});

test('beam reach in steady wind goes straight at polar speed', async () => {
  const result = await routeIsochrones(base({}));
  assert.equal(result.reached, true);
  const hours = (result.track.at(-1)!.timeMs - result.track[0]!.timeMs) / 3_600_000;
  const direct = distanceNm({ lat: 42, lon: -9.5 }, { lat: 42, lon: -9.2 });
  assert.ok(Math.abs(hours - direct / 6.5) < 0.1, `took ${hours} h`);
  assert.equal(simplifyTrack(result.track).length, 2);
});

test('dead upwind it tacks and takes longer than the direct line', async () => {
  const result = await routeIsochrones(base({ end: { lat: 42.25, lon: -9.5 }, conditionsAt: steady(0) }));
  assert.equal(result.reached, true);
  assert.ok(result.track.slice(1).every((p) => p.twaDeg! >= 40), 'never sails in the no-go zone');
  const hours = (result.track.at(-1)!.timeMs - result.track[0]!.timeMs) / 3_600_000;
  assert.ok(hours > 15 / 6.5, `took ${hours} h`);
  assert.ok(simplifyTrack(result.track).length >= 3, 'has at least one tack');
});

test('an island in the way is avoided', async () => {
  const bbox: [number, number, number, number] = [-9.6, 41.9, -9.1, 42.1];
  const water: MultiPolygon = [[
    [[-9.6, 41.9], [-9.1, 41.9], [-9.1, 42.1], [-9.6, 42.1], [-9.6, 41.9]],
    [[-9.4, 41.95], [-9.3, 41.95], [-9.3, 42.05], [-9.4, 42.05], [-9.4, 41.95]],
  ]];
  const grid = rasterizeWater(water, bbox, 0.005);
  assert.equal(grid.isWater(-9.35, 42), false);
  assert.equal(grid.isWater(-9.5, 42), true);
  const result = await routeIsochrones(base({ segmentIsWater: grid.segmentIsWater }));
  assert.equal(result.reached, true);
  for (let i = 1; i < result.track.length; i += 1) {
    const a = result.track[i - 1]!;
    const b = result.track[i]!;
    assert.ok(grid.segmentIsWater([a.lon, a.lat], [b.lon, b.lat]));
  }
  assert.ok(result.track.some((p) => Math.abs(p.lat - 42) > 0.04), 'goes round the island');
  const waypoints = simplifyTrack(result.track, grid.segmentIsWater);
  assert.ok(waypoints.length >= 3 && waypoints.length < result.track.length, 'fewer waypoints, still round the island');
  for (let i = 1; i < waypoints.length; i += 1) {
    assert.ok(grid.segmentIsWater([waypoints[i - 1]!.lon, waypoints[i - 1]!.lat], [waypoints[i]!.lon, waypoints[i]!.lat]), 'simplified legs stay in water');
  }
});

test('a fair current shortens the passage; no wind means not reached', async () => {
  const still = await routeIsochrones(base({}));
  const fair = await routeIsochrones(base({ conditionsAt: steady(0, 12, { eastKn: 2, northKn: 0 }) }));
  assert.ok(fair.track.at(-1)!.timeMs < still.track.at(-1)!.timeMs);
  const calm = await routeIsochrones(base({ maxSteps: 4, conditionsAt: async () => ({ wind: () => null, current: () => null }) }));
  assert.equal(calm.reached, false);
  assert.equal(calm.track.length, 1);
  // Wind for the first hour only: stops there and returns the progress made.
  const short = await routeIsochrones(base({
    end: { lat: 42, lon: -8.5 },
    conditionsAt: async (ms) => ({ wind: () => (ms < Date.parse('2026-12-10T09:00:00Z') ? { speedKn: 12, fromDeg: 0 } : null), current: () => null }),
  }));
  assert.equal(short.reached, false);
  assert.equal(short.isochrones.length, 4);
  assert.ok(short.track.at(-1)!.lon > -9.5 + 0.1, 'kept the progress of the first hour');
});

test('parseWeatherRouteBody validates points, distance, time and polar', async () => {
  const { parseWeatherRouteBody } = await import('../routes/routing.routes.js');
  const ok = parseWeatherRouteBody({
    start: { latitude: 42.2, longitude: -9 }, end: { latitude: 42.25, longitude: -8.8 },
    departure: '2026-12-10T08:00:00Z', polar,
  });
  assert.ok(typeof ok !== 'string' && ok.useCurrents && ok.departureMs === Date.parse('2026-12-10T08:00:00Z'));
  const body = { start: { latitude: 42.2, longitude: -9 }, end: { latitude: 42.25, longitude: -8.8 }, departure: '2026-12-10T08:00:00Z', polar };
  assert.match(String(parseWeatherRouteBody({ ...body, end: { latitude: 55, longitude: -8.8 } })), /within 10°/);
  assert.match(String(parseWeatherRouteBody({ ...body, departure: 'soon' })), /ISO/);
  assert.match(String(parseWeatherRouteBody({ ...body, polar: { twa: [1], tws: [1], speeds: [[1]] } })), /polar/);
  assert.match(String(parseWeatherRouteBody({ ...body, end: body.start })), /same place/);
  const { splitOverLand } = await import('../routes/routing.routes.js');
  const landBetween = (a: [number, number], b: [number, number]) => !(a[0] < 1 && b[0] > 1);
  assert.deepEqual(splitOverLand([[0, 0], [0.5, 0], [2, 0], [3, 0], [4, 0]], landBetween), [[[0, 0], [0.5, 0]], [[2, 0], [3, 0], [4, 0]]]);
});

test('a destination behind a breakwater is reached without circling past it', async () => {
  const bbox: [number, number, number, number] = [-9.6, 41.9, -9.1, 42.1];
  // A breakwater from the north shore down to 41.97 between the start and the end.
  const water: MultiPolygon = [[
    [[-9.6, 41.9], [-9.1, 41.9], [-9.1, 42.1], [-9.6, 42.1], [-9.6, 41.9]],
    [[-9.33, 41.97], [-9.31, 41.97], [-9.31, 42.1], [-9.33, 42.1], [-9.33, 41.97]],
  ]];
  const grid = rasterizeWater(water, bbox, 0.005);
  const result = await routeIsochrones(base({ end: { lat: 42.02, lon: -9.29 }, segmentIsWater: grid.segmentIsWater }));
  assert.equal(result.reached, true);
  const hours = (result.track.at(-1)!.timeMs - result.track[0]!.timeMs) / 3_600_000;
  // Reach to the breakwater end (~8 NM) then beat ~3 NM north: about 2.2 h.
  assert.ok(hours < 2.6, `took ${hours} h`);
});
