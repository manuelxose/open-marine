import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { findS57File } from './enc-downloader.js';

test('finds the base cell inside a NOAA package layout', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'omi-enc-pkg-'));
  try {
    const cellDir = path.join(directory, 'ENC_ROOT', 'US5CA1MS');
    await fs.mkdir(cellDir, { recursive: true });
    await fs.writeFile(path.join(directory, 'ENC_ROOT', 'CATALOG.031'), '');
    await fs.writeFile(path.join(cellDir, 'US5CA1MS.000'), '');
    assert.equal(await findS57File(directory), path.join(cellDir, 'US5CA1MS.000'));
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
