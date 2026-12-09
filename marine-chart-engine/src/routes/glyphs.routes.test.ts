import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { GlyphCache } from './glyphs.routes.js';

test('glyphs are fetched once, served from disk offline, and only for known fonts and ranges', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glyphs-'));
  try {
    const urls: string[] = [];
    let online = true;
    const glyphs = new GlyphCache(dir, (async (url: string) => {
      urls.push(url);
      if (!online) throw new Error('offline');
      return new Response(new Uint8Array([1, 2, 3]));
    }) as typeof fetch);
    assert.deepEqual([...(await glyphs.get('Noto Sans Regular', '0-255'))!], [1, 2, 3]);
    assert.equal(urls[0], 'https://demotiles.maplibre.org/font/Noto%20Sans%20Regular/0-255.pbf');
    online = false;
    assert.deepEqual([...(await glyphs.get('Noto Sans Regular', '0-255'))!], [1, 2, 3], 'offline from disk');
    assert.equal(await glyphs.get('Noto Sans Bold', '256-511'), null, 'never fetched, offline');
    assert.equal(await glyphs.get('../../etc', '0-255'), null, 'unknown font');
    assert.equal(await glyphs.get('Noto Sans Regular', '0-300'), null, 'not a glyph range');
    assert.equal(urls.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
