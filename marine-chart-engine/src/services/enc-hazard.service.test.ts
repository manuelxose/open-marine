import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { EncHazardService } from './enc-hazard.service.js';
import type { ChartRegistryService } from './chart-registry.service.js';

test('returns indexed shallow features inside the look-ahead corridor', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'omi-enc-hazard-'));
  const mbtiles = path.join(directory, 'test.mbtiles');
  await fs.writeFile(mbtiles, '');
  const index = new Database(`${mbtiles}.enc-index.sqlite`);
  index.exec(`
    CREATE TABLE enc_features (
      id INTEGER PRIMARY KEY, object_class TEXT, layer TEXT,
      geometry_json TEXT, properties_json TEXT
    );
    CREATE VIRTUAL TABLE enc_features_rtree USING rtree(id, min_lon, max_lon, min_lat, max_lat);
  `);
  const feature = index.prepare(
    'INSERT INTO enc_features(object_class, layer, geometry_json, properties_json) VALUES (?, ?, ?, ?)',
  ).run('SOUNDG', 'soundings', JSON.stringify({ type: 'Point', coordinates: [-8.8, 42.201] }), JSON.stringify({ depth: 1.2 }));
  index.prepare(
    'INSERT INTO enc_features_rtree(id, min_lon, max_lon, min_lat, max_lat) VALUES (?, ?, ?, ?, ?)',
  ).run(feature.lastInsertRowid, -8.8, -8.8, 42.201, 42.201);
  index.close();

  try {
    const registry = {
      list: () => [{ id: 'test', kind: 'vector', available: true }],
      mbtilesPath: () => mbtiles,
    } as unknown as ChartRegistryService;
    const result = new EncHazardService(registry).query({
      chartIds: ['test'],
      position: { latitude: 42.2, longitude: -8.8 },
      courseDeg: 0,
      speedMps: 2,
      draftM: 1.5,
      underKeelClearanceM: 0.5,
      safetyDepthM: 2,
      lookAheadMinutes: 6,
      corridorWidthM: 100,
    }) as {
      coverage: string;
      minDepthM: number;
      hazards: { features: unknown[] };
    };
    assert.equal(result.coverage, 'available');
    assert.equal(result.minDepthM, 1.2);
    assert.equal(result.hazards.features.length, 1);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('reports unavailable rather than inferring safe water without an ENC index', () => {
  const registry = {
    list: () => [],
    mbtilesPath: () => null,
  } as unknown as ChartRegistryService;
  const result = new EncHazardService(registry).query({
    chartIds: [],
    position: { latitude: 42.2, longitude: -8.8 },
    courseDeg: 0,
    speedMps: 0,
    draftM: 1.5,
    underKeelClearanceM: 0.5,
    safetyDepthM: 2,
    lookAheadMinutes: 6,
    corridorWidthM: 100,
  }) as { coverage: string };
  assert.equal(result.coverage, 'unavailable');
});

const indexedChart = async (rows: Array<{ objectClass: string; layer: string; geometry: object; properties: object; bbox: number[] }>) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'omi-enc-route-'));
  const mbtiles = path.join(directory, 'test.mbtiles');
  await fs.writeFile(mbtiles, '');
  const index = new Database(`${mbtiles}.enc-index.sqlite`);
  index.exec(`
    CREATE TABLE enc_features (id INTEGER PRIMARY KEY, object_class TEXT, layer TEXT, geometry_json TEXT, properties_json TEXT);
    CREATE VIRTUAL TABLE enc_features_rtree USING rtree(id, min_lon, max_lon, min_lat, max_lat);
  `);
  for (const row of rows) {
    const inserted = index.prepare('INSERT INTO enc_features(object_class, layer, geometry_json, properties_json) VALUES (?, ?, ?, ?)')
      .run(row.objectClass, row.layer, JSON.stringify(row.geometry), JSON.stringify(row.properties));
    index.prepare('INSERT INTO enc_features_rtree(id, min_lon, max_lon, min_lat, max_lat) VALUES (?, ?, ?, ?, ?)')
      .run(inserted.lastInsertRowid, row.bbox[0], row.bbox[2], row.bbox[1], row.bbox[3]);
  }
  index.close();
  const registry = {
    list: () => [{ id: 'test', kind: 'vector', available: true }],
    mbtilesPath: () => mbtiles,
  } as unknown as ChartRegistryService;
  return { service: new EncHazardService(registry), cleanup: () => fs.rm(directory, { recursive: true, force: true }) };
};

const square = (lon: number, lat: number, size: number) => ({
  type: 'Polygon',
  coordinates: [[[lon, lat], [lon + size, lat], [lon + size, lat + size], [lon, lat + size], [lon, lat]]],
});

test('route check flags only the leg that crosses shallow or unsurveyed water, land or a wreck', async () => {
  const { service, cleanup } = await indexedChart([
    // Depth area 0–10.9 m on leg 0: its least depth (DRVAL1) is what counts.
    { objectClass: 'DEPARE', layer: 'depth_areas', geometry: square(-8.805, 42.204, 0.01), properties: { drval1: 0, drval2: 10.9 }, bbox: [-8.805, 42.204, -8.795, 42.214] },
    // Deep water on leg 1.
    { objectClass: 'DEPARE', layer: 'depth_areas', geometry: square(-8.805, 42.304, 0.01), properties: { drval1: 20, drval2: 50 }, bbox: [-8.805, 42.304, -8.795, 42.314] },
    // A wreck charted at 30 m on leg 1 is not an isolated danger at 2 m.
    { objectClass: 'WRECKS', layer: 'hazards', geometry: { type: 'Point', coordinates: [-8.8, 42.35] }, properties: { valsou: 30 }, bbox: [-8.8, 42.35, -8.8, 42.35] },
    // Land on leg 2.
    { objectClass: 'LNDARE', layer: 'land', geometry: square(-8.705, 42.395, 0.01), properties: {}, bbox: [-8.705, 42.395, -8.695, 42.405] },
    // Unsurveyed water on leg 3.
    { objectClass: 'UNSARE', layer: 'depth_areas', geometry: square(-8.605, 42.445, 0.01), properties: {}, bbox: [-8.605, 42.445, -8.595, 42.455] },
  ]);
  try {
    const result = service.checkRoute({
      chartIds: [],
      waypoints: [
        { latitude: 42.2, longitude: -8.8 },
        { latitude: 42.3, longitude: -8.8 },
        { latitude: 42.4, longitude: -8.8 },
        { latitude: 42.4, longitude: -8.6 },
        { latitude: 42.5, longitude: -8.6 },
      ],
      draftM: 1.5,
      underKeelClearanceM: 0.5,
      safetyDepthM: 2,
      corridorWidthM: 100,
    }) as { coverage: string; safetyDepthM: number; legs: Array<{ index: number; unsafe: boolean; minDepthM: number | null; truncated: boolean }> };
    assert.equal(result.coverage, 'available');
    assert.equal(result.safetyDepthM, 2);
    assert.deepEqual(result.legs.map((leg) => leg.unsafe), [true, false, true, true]);
    assert.equal(result.legs[0]!.minDepthM, 0);
    assert.equal(result.legs[1]!.minDepthM, 20);
    assert.ok(result.legs.every((leg) => !leg.truncated));
  } finally {
    await cleanup();
  }
});

test('route check rejects a route with fewer than two waypoints', () => {
  const service = new EncHazardService({ list: () => [], mbtilesPath: () => null } as unknown as ChartRegistryService);
  assert.throws(() => service.checkRoute({
    chartIds: [], waypoints: [{ latitude: 42.2, longitude: -8.8 }],
    draftM: 1.5, underKeelClearanceM: 0.5, safetyDepthM: 2, corridorWidthM: 100,
  }), /Invalid ENC route check/);
});
