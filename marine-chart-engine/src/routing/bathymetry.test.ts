import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { MultiPolygon } from 'polygon-clipping';
import { BathymetryService, elevationAt, parseEmodnetText, parseEsriAscii, type BathymetryResult } from './bathymetry.js';
import { buildRoutingGrid } from './routing-grid.js';

// Same layout as the EMODnet WCS text/plain answer: 3 columns × 2 rows, 0.01° cells.
const emodnet = (values: string) => `Grid bounds: GeneralBounds[(-9.0, 42.0), (-8.97, 42.02)]
Grid CRS: GEOGCS["WGS 84"]
Grid range: GridEnvelope2D[0..2, 0..1]
Grid to world: PARAM_MT["Affine",
  PARAMETER["num_row", 3],
  PARAMETER["num_col", 3],
  PARAMETER["elt_0_0", 0.01],
  PARAMETER["elt_0_2", -8.995],
  PARAMETER["elt_1_1", -0.01],
  PARAMETER["elt_1_2", 42.015]]
Contents:
Band 0:
${values}
`;
const esri = `ncols 3
nrows 2
xllcenter -8.995
yllcenter 42.005
cellsize 0.01
nodata_value -9999999
-30 -20 5
-40 -9999999 12
`;

test('parses the EMODnet text grid and the ESRI ASCII grid the same way', () => {
  const a = parseEmodnetText(emodnet('-30.5 -20 5\n-40 -35 12'));
  assert.deepEqual([a.west, a.north, a.cell, a.cols, a.rows], [-8.995, 42.015, 0.01, 3, 2]);
  assert.equal(elevationAt(a, -8.995, 42.015), -30.5);
  assert.equal(elevationAt(a, -8.975, 42.005), 12);
  assert.ok(Number.isNaN(elevationAt(a, -8.5, 42)));
  const b = parseEsriAscii(esri);
  assert.deepEqual([b.west, b.north, b.cols, b.rows], [-8.995, 42.015, 3, 2]);
  assert.equal(elevationAt(b, -8.975, 42.015), 5);
  assert.ok(Number.isNaN(elevationAt(b, -8.985, 42.005)), 'nodata becomes NaN');
  assert.throws(() => parseEmodnetText(emodnet('-30 -20')), /Incomplete/);
});

test('EMODnet first, ETOPO where EMODnet has no data, cached on disk, null offline', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bathy-'));
  try {
    const calls: string[] = [];
    let online = true;
    const fake = (async (url: string) => {
      calls.push(url);
      if (!online) throw new Error('offline');
      const body = url.includes('emodnet')
        ? emodnet(url.includes('Lat(30') ? '0 0 0\n0 0 0' : '-30 -20 5\n-40 -35 12')
        : esri;
      return new Response(body);
    }) as typeof fetch;
    const service = new BathymetryService(dir, fake);
    const europe = await service.grid([-9, 42, -8.9, 42.1]);
    assert.equal(europe?.source, 'EMODnet DTM');
    const ocean = await service.grid([-40, 30, -39.9, 30.1]);
    assert.equal(ocean?.source, 'ETOPO 2022', 'all-zero EMODnet answer falls back to ETOPO');
    online = false;
    const cached = await service.grid([-8.95, 42.05, -8.92, 42.08]);
    assert.equal(cached?.source, 'EMODnet DTM', 'same 0.25° area comes from the cache');
    assert.equal(elevationAt(cached!.grid, -8.995, 42.015), -30);
    assert.equal(await service.grid([10, 10, 10.1, 10.1]), null);
    assert.ok(calls.some((u) => u.includes('scaleFactor')) === false, 'small areas are fetched at full resolution');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('routing grid: safety depth, ENC over the depth model, hazards and fallback', () => {
  const bbox: [number, number, number, number] = [0, 0, 0.1, 0.1];
  // 10 × 10 cells of 0.01°: 5 m deep everywhere, 1 m deep in column 2.
  const values = new Float32Array(100).map((_, i) => (i % 10 === 2 ? -1 : -5));
  const bathymetry: BathymetryResult = { source: 'EMODnet DTM', grid: { west: 0.005, north: 0.095, cell: 0.01, cols: 10, rows: 10, values } };
  const base = { bbox, bathymetry, enc: null, hazards: [], fallbackWater: () => [] as MultiPolygon };

  const shallowOk = buildRoutingGrid({ ...base, safetyDepthM: 0 });
  assert.equal(shallowOk.grid.isWater(0.025, 0.05), true);
  const deep = buildRoutingGrid({ ...base, safetyDepthM: 2 });
  assert.equal(deep.grid.isWater(0.025, 0.05), false, '1 m is too shallow for 2 m');
  assert.equal(deep.grid.isWater(0.055, 0.05), true);
  assert.deepEqual(deep.sources, ['EMODnet DTM']);

  // ENC covers the east half and charts land there; a rock sits in the west half.
  const square = (w: number, s: number, e: number, n: number): MultiPolygon => [[[[w, s], [e, s], [e, n], [w, n], [w, s]]]];
  const withEnc = buildRoutingGrid({
    ...base, safetyDepthM: 0,
    enc: { coverage: square(0.05, 0, 0.1, 0.1), water: square(0.05, 0, 0.08, 0.1) },
    hazards: [{ geometry: { type: 'Point', coordinates: [0.015, 0.015] } }],
  });
  assert.equal(withEnc.grid.isWater(0.09, 0.05), false, 'ENC land beats the depth model');
  assert.equal(withEnc.grid.isWater(0.06, 0.05), true);
  assert.equal(withEnc.grid.isWater(0.015, 0.015), false, 'point hazard blocks its cell');
  assert.equal(withEnc.grid.isWater(0.035, 0.035), true);
  // An obstruction smaller than a cell, away from any cell centre, still blocks around it.
  const tiny = buildRoutingGrid({ ...base, safetyDepthM: 0, hazards: [{ geometry: { type: 'Polygon', coordinates: square(0.0301, 0.0301, 0.0304, 0.0304)[0] } }] });
  assert.equal(tiny.grid.isWater(0.035, 0.035), false);
  assert.equal(tiny.grid.isWater(0.025, 0.025), false, 'with one cell of clearance');
  assert.equal(tiny.grid.segmentIsWater([0.005, 0.0302], [0.095, 0.0302]), false);
  assert.deepEqual(withEnc.sources, ['ENC', 'EMODnet DTM']);
  assert.deepEqual(withEnc.grid.nearestWater(0.09, 0.05, 0.05)?.map((v) => Number(v.toFixed(4))), [0.0795, 0.0505]);

  const offline = buildRoutingGrid({ ...base, bathymetry: null, safetyDepthM: 0, fallbackWater: () => square(0, 0, 0.1, 0.1) });
  assert.equal(offline.coarse, true);
  assert.equal(offline.grid.isWater(0.05, 0.05), true);
});
