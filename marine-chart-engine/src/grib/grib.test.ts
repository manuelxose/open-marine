import assert from 'node:assert/strict';
import test from 'node:test';
import { parseGribInfo, readBand, type GribManifest, type GribStore } from './grib-store.js';
import { candidateCycles, nomadsUrl } from './nomads.js';
import { bracketFrames, GribProvider, pickGrib, sampleRegularGrid } from '../marine-environment/infrastructure/grib.provider.js';
import { parseGribDownload } from '../routes/grib.routes.js';
import { gribToWindFeatures } from '../routes/weather.routes.js';
import type { MarineFieldRequest, ProviderCandidate } from '../marine-environment/domain/marine-field.js';
import { ModelSelector } from '../marine-environment/application/model-selector.js';

const T0 = Date.parse('2026-12-09T12:00:00Z') / 1000;
const band = (n: number, element: string, validSeconds: number, level = '10-HTGL') => ({
  band: n,
  metadata: { '': { GRIB_ELEMENT: element, GRIB_SHORT_NAME: level, GRIB_REF_TIME: String(T0), GRIB_VALID_TIME: String(validSeconds) } },
});

// Shape of `gdalinfo -json` for a 3×2 GFS clip: two frames 3 h apart, plus a level the provider must skip.
const info = {
  size: [3, 2] as [number, number],
  geoTransform: [349.875, 0.25, 0, 43.125, 0, -0.25] as [number, number, number, number, number, number],
  bands: [
    band(1, 'GUST', T0, '0-SFC'),
    band(2, 'UGRD', T0),
    band(3, 'VGRD', T0),
    band(4, 'UGRD', T0, '100-HTGL'),
    band(5, 'UGRD', T0 + 10_800),
    band(6, 'VGRD', T0 + 10_800),
  ],
};

const manifestFrom = (overrides: Partial<GribManifest> = {}): GribManifest => ({
  id: 'grib-test',
  label: 'test',
  source: 'gfs',
  importedAt: '2026-12-09T15:00:00Z',
  sizeBytes: 1,
  ...parseGribInfo(info),
  ...overrides,
});

test('parseGribInfo reads grid, frames and variables, wrapping 0–360 longitudes', () => {
  const parsed = parseGribInfo(info);
  assert.deepEqual(parsed.origin, [-10, 42.75]);
  assert.deepEqual(parsed.bbox, [-10, 42.75, -9.5, 43]);
  assert.deepEqual(parsed.variables, ['wind']);
  assert.equal(parsed.frames.length, 2);
  assert.deepEqual(parsed.frames[0]!.bands, { GUST: 0, UGRD: 1, VGRD: 2 });
  assert.deepEqual(parsed.frames[1]!.bands, { UGRD: 4, VGRD: 5 });
  assert.equal(parsed.runTime, '2026-12-09T12:00:00.000Z');
  assert.equal(parsed.expiresAt, '2026-12-09T15:00:00.000Z');
  assert.throws(() => parseGribInfo({ ...info, bands: [band(1, 'TMP', T0)] }), /no 10 m wind/);
});

test('readBand flips GDAL rows to south-first and maps no-data to null', () => {
  const manifest = manifestFrom({ noData: 9999 });
  // band 0: north row [1,2,3], south row [4,5,9999]
  const values = new Float32Array([1, 2, 3, 4, 5, 9999, ...new Array(30).fill(0)]);
  assert.deepEqual(readBand(manifest, values, 0), [4, 5, null, 1, 2, 3]);
});

test('pickGrib and bracketFrames choose the newest covering file and interpolation weight', () => {
  const older = manifestFrom({ id: 'old' });
  const newer = manifestFrom({ id: 'new' });
  const request = (time: string, bbox: MarineFieldRequest['bbox'] = [-9.9, 42.8, -9.6, 42.9]): MarineFieldRequest => ({
    variable: 'wind', bbox, time, source: 'auto', currentConditions: false,
  });
  assert.equal(pickGrib([newer, older], request('2026-12-09T13:00:00Z'))?.id, 'new');
  assert.equal(pickGrib([newer], request('2026-12-09T20:00:00Z')), null, 'outside the forecast span');
  assert.equal(pickGrib([newer], request('2026-12-09T13:00:00Z', [0, 0, 1, 1])), null, 'outside the area');
  assert.equal(pickGrib([newer], { ...request('2026-12-09T13:00:00Z'), variable: 'waves' }), null);
  assert.deepEqual(bracketFrames(newer, Date.parse('2026-12-09T13:00:00Z')), { before: 0, after: 1, weight: 1 / 3 });
  assert.deepEqual(bracketFrames(newer, Date.parse('2026-12-09T11:00:00Z')), { before: 0, after: 0, weight: 0 });
  assert.deepEqual(bracketFrames(newer, Date.parse('2026-12-09T16:00:00Z')), { before: 1, after: 1, weight: 0 });
});

test('GribProvider returns a regular wind field with meteorological direction', async () => {
  const manifest = manifestFrom();
  const cells = 6;
  const values = new Float32Array(cells * 6);
  values.fill(0);
  values.fill(5, cells * 1, cells * 2); // UGRD frame 0: 5 m/s eastward → wind from 270°
  values.fill(-4, cells * 5, cells * 6); // VGRD frame 1: 4 m/s southward → wind from 0°
  const store = { list: async () => [manifest], values: async () => values } as unknown as GribStore;
  const provider = new GribProvider(store);
  const request: MarineFieldRequest = {
    variable: 'wind', bbox: [-9.9, 42.8, -9.6, 42.9], time: '2026-12-09T12:00:00Z', source: 'grib', currentConditions: false,
  };
  assert.equal((await provider.describe(request)).coversViewport, true);
  const field = await provider.getField(request);
  assert.equal(field.dataGrid.kind, 'regular');
  assert.equal(field.metadata.isInterpolated, false);
  assert.equal(field.dataGrid.components['speed']![0], 5);
  assert.equal(field.dataGrid.components['directionFrom']![0], 270);
  assert.equal(field.dataGrid.components['gust']![0], 0);

  const later = await provider.getField({ ...request, time: '2026-12-09T15:00:00Z' });
  assert.equal(later.dataGrid.components['speed']![0], 4);
  assert.equal(later.dataGrid.components['directionFrom']![0], 0);
  assert.equal(later.metadata.forecastLeadTimeHours, 3);

  // A view smaller than one GRIB cell still gets a 16×16 render grid, with a speed cell per arrow.
  const wind = gribToWindFeatures(field, [-9.9, 42.8, -9.6, 42.95]);
  assert.equal(wind.field.features.length, 256);
  assert.equal(wind.cells.length, 256);
  assert.equal(wind.field.features[0]!.properties.directionDeg, 270);
  assert.equal(wind.field.features[0]!.properties.flowDirectionDeg, 90);
  assert.ok(Math.abs(wind.cells[0]!.properties.speedKnots - 9.72) < 0.01, '5 m/s ≈ 9.72 kn');
  // Nothing past the GRIB's last node.
  const partial = gribToWindFeatures(field, [-10.5, 42.75, -9.5, 43]);
  assert.ok(partial.field.features.every((f) => f.geometry.coordinates[0] >= -10));
  assert.ok(partial.field.features.length > 0 && partial.field.features.length < 256);
  await assert.rejects(provider.getField({ ...request, time: '2027-01-01T00:00:00Z' }), /No imported GRIB/);
});

test('NOMADS URL snaps the area to the grid and cycles step back 6 h', () => {
  const cycle = new Date('2026-12-09T12:00:00Z');
  const url = nomadsUrl('gfs', cycle, 3, [-9.9, 41.1, -8.2, 42.9]);
  assert.match(url, /filter_gfs_0p25\.pl\?dir=%2Fgfs\.20261209%2F12%2Fatmos&file=gfs\.t12z\.pgrb2\.0p25\.f003/);
  assert.match(url, /leftlon=-10&rightlon=-8&toplat=43&bottomlat=41$/);
  assert.match(nomadsUrl('gfswave', cycle, 0, [0, 0, 1, 1]), /wave%2Fgridded&file=gfswave\.t12z\.global\.0p25\.f000\.grib2&var_HTSGW/);
  assert.deepEqual(
    candidateCycles(new Date('2026-12-09T17:30:00Z'), 3).map((d) => d.toISOString()),
    ['2026-12-09T12:00:00.000Z', '2026-12-09T06:00:00.000Z', '2026-12-09T00:00:00.000Z'],
  );
});

test('parseGribDownload validates model, area and hours', () => {
  assert.deepEqual(parseGribDownload({ model: 'gfs', bbox: [-10, 41, -8, 43], hours: 48 }), {
    model: 'gfs', bbox: [-10, 41, -8, 43], hours: 48,
  });
  assert.equal(parseGribDownload({ model: 'ecmwf', bbox: [-10, 41, -8, 43], hours: 48 }), null);
  assert.equal(parseGribDownload({ model: 'gfs', bbox: [-8, 41, -10, 43], hours: 48 }), null);
  assert.equal(parseGribDownload({ model: 'gfs', bbox: [-50, 0, 0, 10], hours: 48 }), null);
  assert.equal(parseGribDownload({ model: 'gfs', bbox: [-10, 41, -8, 43], hours: 500 }), null);
});

test('sampleRegularGrid interpolates bilinearly and skips missing corners', () => {
  const grid = { width: 2, height: 2, origin: [0, 0] as [number, number], spacing: [1, 1] as [number, number] };
  assert.equal(sampleRegularGrid(grid, [0, 10, 20, 30], 0.5, 0.5), 15);
  assert.equal(sampleRegularGrid(grid, [0, 10, 20, 30], 1, 0), 10);
  assert.equal(sampleRegularGrid(grid, [null, 10, 20, 30], 0.5, 0.5), 20);
  assert.equal(sampleRegularGrid(grid, [null, null, null, null], 0.5, 0.5), null);
});

test('an imported GRIB outranks automatic sources, but not when it does not cover the view', () => {
  const candidate = (providerId: string, extra: Partial<ProviderCandidate>): ProviderCandidate => ({
    providerId, providerLabel: providerId, variable: 'waves', health: 'available', coversViewport: true,
    spatialResolutionMeters: 3000, temporalResolutionMinutes: 60, ageMinutes: null, coastalSuitability: 0.8,
    observation: false, missingVariables: [], latencyMs: null, ...extra,
  });
  const copernicus = candidate('copernicus', {});
  const grib = candidate('grib', { spatialResolutionMeters: 27830, temporalResolutionMinutes: 180, ageMinutes: 300, coastalSuitability: 0.3, preferred: true });
  const selector = new ModelSelector();
  assert.equal(selector.rank([copernicus, grib], false).selected, 'grib');
  assert.equal(selector.rank([copernicus, { ...grib, coversViewport: false }], false).selected, 'copernicus');
});
