import assert from 'node:assert/strict';
import test from 'node:test';
import type { WindFieldFeatureCollection } from '../marine-environment/infrastructure/wind-field.service.js';
import { atmosphereCells } from './weather.routes.js';

test('atmosphere cells tile the sampled grid and skip nodes without a value', () => {
  const node = (longitude: number, pressure: number | null) => ({
    type: 'Feature' as const,
    geometry: { type: 'Point' as const, coordinates: [longitude, 42] as [number, number] },
    properties: {
      featureType: 'windDirection' as const, speedKnots: 8, gustKnots: null, directionDeg: 200, flowDirectionDeg: 20,
      validTime: '2026-12-10T22:00', modelLatitude: null, modelLongitude: null, nearestSourceDistanceKm: 0,
      interpolation: 'none' as const, pressure,
    },
  });
  const field: WindFieldFeatureCollection = {
    type: 'FeatureCollection',
    features: [node(-9, 1014.2), node(-8.5, null), node(-8, 1016)],
    properties: {
      state: 'fresh', fetchedAt: '2026-12-10T22:05:00.000Z', attribution: 'Open-Meteo weather forecast',
      bounds: [-9, 42, -8, 43], grid: { columns: 3, rows: 5, pointCount: 3, approximateSpacingKm: 40 },
    },
  };

  const cells = atmosphereCells(field, 'pressure');

  assert.deepEqual(cells.features.map((cell) => cell.properties.value), [1014.2, 1016]);
  assert.equal(cells.features[0]?.properties.unit, 'hPa');
  // 3 columns over 1 degree: cells are 0.5 degrees wide, centred on the node.
  assert.deepEqual(cells.features[0]?.geometry.coordinates[0]?.[0], [-9.25, 41.875]);
  assert.deepEqual(cells.features[0]?.geometry.coordinates[0]?.[2], [-8.75, 42.125]);
});
