import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createUiServer } from './serve-ui.mjs';

test('serve-ui: app shell for routes, cached hashed assets, gzip, no escape from the build', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<app-root></app-root>');
  fs.writeFileSync(path.join(dir, 'main-ABCD1234.js'), 'console.log(1)'.repeat(50));
  fs.writeFileSync(path.join(os.tmpdir(), 'secret.txt'), 'no');
  const server = createUiServer(dir).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const route = await fetch(`${base}/chart?signalKHost=192.168.1.43`);
    assert.equal(await route.text(), '<app-root></app-root>');
    assert.equal(route.headers.get('cache-control'), 'no-cache');
    const js = await fetch(`${base}/main-ABCD1234.js`, { headers: { 'accept-encoding': 'gzip' } });
    assert.equal(js.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(js.headers.get('content-type'), 'text/javascript; charset=utf-8');
    assert.match(await js.text(), /^console\.log\(1\)/, 'fetch decodes the gzip body');
    assert.equal((await fetch(`${base}/missing.js`)).status, 404);
    const escape = await fetch(`${base}/..%2fsecret.txt`);
    assert.equal(escape.status, 404, 'a path above the build stays inside it');
    assert.equal((await fetch(`${base}/%E0%A4%A`)).status, 400);
    assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 405);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.join(os.tmpdir(), 'secret.txt'), { force: true });
  }
});

test('serve-ui: starts the chart engine for its own pages only, and says why it could not', async () => {
  let starts = 0;
  let failure = null;
  const server = createUiServer(os.tmpdir(), async () => {
    starts += 1;
    if (failure) throw failure;
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (headers) => fetch(`${base}/api/chart-engine/start`, { method: 'POST', headers });
  try {
    assert.equal((await fetch(`${base}/api/chart-engine/start`)).status, 405);
    assert.equal((await post({})).status, 403);
    assert.equal((await post({ origin: 'http://evil.example' })).status, 403);
    assert.equal(starts, 0);
    assert.equal((await post({ origin: base })).status, 200);
    assert.equal(starts, 1);
    failure = new Error('no tsx');
    const failed = await post({ origin: base });
    assert.equal(failed.status, 503);
    assert.equal((await failed.json()).message, 'no tsx');
  } finally {
    server.close();
  }
});
