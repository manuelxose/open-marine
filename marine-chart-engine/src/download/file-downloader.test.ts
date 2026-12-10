import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { downloadFile } from './file-downloader.js';

const content = crypto.randomBytes(300_000);

const withServer = async (handler: http.RequestListener, run: (url: string, target: string) => Promise<void>): Promise<void> => {
  const server = http.createServer(handler).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omi-download-'));
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/chart.zip`, path.join(directory, 'chart'));
  } finally {
    server.closeAllConnections();
    server.close();
  }
};

test('downloadFile resumes a cut connection from where it stopped', async () => {
  const ranges: Array<string | undefined> = [];
  await withServer((request, response) => {
    ranges.push(request.headers.range);
    const start = Number(/bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0);
    response.writeHead(start > 0 ? 206 : 200, { 'content-length': content.length - start, etag: '"v1"' });
    if (start > 0) response.end(content.subarray(start));
    else response.write(content.subarray(0, 100_000), () => setTimeout(() => response.destroy(), 50));
  }, async (url, target) => {
    const progress: number[] = [];
    await downloadFile({
      url, target, reserveBytes: 0, retryDelayMs: 1,
      expectedSha256: crypto.createHash('sha256').update(content).digest('hex'),
      onProgress: (done, total) => { assert.equal(total, content.length); progress.push(done); },
    });
    assert.deepEqual(fs.readFileSync(target), content);
    assert.equal(progress.at(-1), content.length);
    assert.equal(ranges.length, 2);
    assert.match(ranges[1]!, /^bytes=[1-9]\d*-$/);
    assert.deepEqual(fs.readdirSync(path.dirname(target)), ['chart'], 'no partial files left');
  });
});

test('downloadFile does not retry a missing file, nor start without disk space', async () => {
  let requests = 0;
  await withServer((request, response) => {
    requests += 1;
    if (requests === 1) response.writeHead(404).end();
    else response.writeHead(200, { 'content-length': content.length }).end(content);
  }, async (url, target) => {
    await assert.rejects(downloadFile({ url, target, reserveBytes: 0, retryDelayMs: 1 }), /returned 404/);
    await assert.rejects(downloadFile({ url, target, reserveBytes: Number.MAX_SAFE_INTEGER }), /free disk space/);
    assert.equal(requests, 2);
    assert.equal(fs.existsSync(target), false);
  });
});
