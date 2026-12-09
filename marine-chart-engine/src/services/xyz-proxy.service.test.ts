import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { TileCacheService } from './tile-cache.service.js';
import { XyzProxyService } from './xyz-proxy.service.js';

const png = (marker: number): Buffer => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, marker)]);

test('an expired tile is refreshed online and still served offline', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tiles-'));
  const originalFetch = globalThis.fetch;
  try {
    const cache = new TileCacheService({ cacheDir: dir, ttlDays: 30 });
    const proxy = new XyzProxyService(cache);
    proxy.registerProvider({ id: 'osm', tileUrlTemplate: 'https://example.test/{z}/{x}/{y}.png' });
    let online = true;
    let fetches = 0;
    globalThis.fetch = (async () => {
      fetches += 1;
      if (!online) throw new Error('offline');
      return new Response(new Uint8Array(png(fetches)), { headers: { 'content-type': 'image/png' } });
    }) as typeof fetch;

    assert.equal((await proxy.fetchTile('osm', 5, 1, 2))?.data.at(-1), 1);
    assert.equal((await proxy.fetchTile('osm', 5, 1, 2))?.data.at(-1), 1, 'fresh tile from cache');
    assert.equal(fetches, 1);

    const file = path.join(dir, 'osm', '5', '1', '2.png');
    const old = new Date(Date.now() - 40 * 86_400_000);
    fs.utimesSync(file, old, old);
    online = false;
    assert.equal((await proxy.fetchTile('osm', 5, 1, 2))?.data.at(-1), 1, 'expired tile served offline');
    assert.ok(fs.existsSync(file), 'and kept on disk');
    online = true;
    assert.equal((await proxy.fetchTile('osm', 5, 1, 2))?.data.at(-1), 3, 'refreshed when back online');
    online = false;
    assert.equal(await proxy.fetchTile('osm', 6, 0, 0), null, 'never cached and offline: nothing');
  } finally {
    globalThis.fetch = originalFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
