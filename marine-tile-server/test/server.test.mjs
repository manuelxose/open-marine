import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import Database from 'better-sqlite3';

test('serves MBTiles using TMS rows and reports missing tiles', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'omi-tiles-'));
  const file = join(directory, 'chart.mbtiles');
  const db = new Database(file);
  db.exec('CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB); CREATE TABLE metadata (name TEXT, value TEXT)');
  db.prepare('INSERT INTO tiles VALUES (?, ?, ?, ?)').run(2, 1, 3, Buffer.from('tile'));
  db.prepare('INSERT INTO metadata VALUES (?, ?)').run('name', 'test chart');
  db.close();
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const child = spawn(process.execPath, ['dist/index.js'], { env: { ...process.env, PORT: String(port), MBTILES_PATH: file } });
  const exited = new Promise(resolve => child.once('exit', resolve));
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server startup timed out')), 10000);
      child.once('exit', code => reject(new Error(`server exited: ${code}`)));
      child.stdout.on('data', data => {
        if (data.toString().includes('Tile server listening')) { clearTimeout(timer); resolve(); }
      });
    });
    const base = `http://127.0.0.1:${port}`;
    const tile = await fetch(`${base}/tiles/2/1/0.png`);
    assert.equal(tile.status, 200);
    assert.equal(tile.headers.get('content-type'), 'image/png');
    assert.equal(await tile.text(), 'tile');
    assert.equal((await fetch(`${base}/tiles/2/1/1.png`)).status, 404);
    assert.deepEqual(await (await fetch(`${base}/metadata`)).json(), { name: 'test chart' });
  } finally {
    child.kill();
    await exited;
    rmSync(directory, { recursive: true, force: true });
  }
});
