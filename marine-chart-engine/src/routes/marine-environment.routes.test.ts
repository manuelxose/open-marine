import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRoutePoints } from './marine-environment.routes.js';

test('parseRoutePoints accepts timed positions and rejects bad or oversized input', () => {
  assert.deepEqual(parseRoutePoints({ points: [{ latitude: 42.2, longitude: -8.8, time: '2026-12-10T06:00:00Z' }] }), [
    { latitude: 42.2, longitude: -8.8, time: '2026-12-10T06:00:00.000Z' },
  ]);
  assert.equal(parseRoutePoints({ points: [] }), null);
  assert.equal(parseRoutePoints({ points: [{ latitude: 95, longitude: 0, time: '2026-12-10T06:00:00Z' }] }), null);
  assert.equal(parseRoutePoints({ points: [{ latitude: 42, longitude: -8, time: 'soon' }] }), null);
  assert.equal(parseRoutePoints({ points: Array.from({ length: 41 }, () => ({ latitude: 0, longitude: 0, time: '2026-12-10T06:00:00Z' })) }), null);
  assert.equal(parseRoutePoints(null), null);
});
