import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { EnvironmentCatalogService } from './environment-catalog.service.js';

test('environment catalog offers every weather layer without a key and lists Copernicus frames', async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'omi-environment-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dataDir, 'environment', 'currents'), { recursive: true });
  await fs.writeFile(path.join(dataDir, 'environment', 'manifest.json'), JSON.stringify({
    updatedAt: new Date().toISOString(),
    layers: { currents: ['2026-07-22T12:00:00Z'] },
  }));
  const frame = path.join(dataDir, 'environment', 'currents', '2026-07-22T12-00-00Z.geojson');
  await fs.writeFile(frame, '{"type":"FeatureCollection","features":[]}');

  const catalog = new EnvironmentCatalogService(dataDir, 'http://localhost:8088', false);
  const layers = catalog.list();
  // No weather layer needs a key: only the OpenWeatherMap tiles do.
  const wind = layers.find((layer) => layer.id === 'wind');
  assert.equal(wind?.available, true);
  assert.equal(wind?.tileUrl, undefined);
  assert.match(wind?.vectorUrl ?? '', /wind-field\.geojson$/);
  const pressure = layers.find((layer) => layer.id === 'pressure');
  assert.equal(pressure?.available, true);
  assert.equal(pressure?.tileUrl, undefined);
  assert.match(pressure?.vectorUrl ?? '', /weather\/atmosphere\/pressure\.geojson$/);
  const keyed = new EnvironmentCatalogService(dataDir, 'http://localhost:8088', true).list();
  assert.match(keyed.find((layer) => layer.id === 'wind')?.tileUrl ?? '', /environment\/wind\//);
  assert.equal(layers.find((layer) => layer.id === 'currents')?.state, 'cached');
  assert.equal(catalog.framePath('currents', '2026-07-22T12:00:00Z'), frame);
  assert.equal(catalog.framePath('currents', '../../secret'), null);
});
