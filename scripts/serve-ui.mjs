#!/usr/bin/env node
// Production server for the built UI on the Raspberry Pi: static files, SPA fallback, gzip kept in memory.
// No dependencies; `ng serve` compiles on every boot and is far too heavy for the Pi.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { CHART_ENGINE_START_PATH, handleChartEngineStart } from './chart-engine-launcher.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.pbf': 'application/x-protobuf', '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.webmanifest', '.txt']);
// Angular's build names bundles with a content hash (main-ABC123XY.js): they never change.
const HASHED = /-[A-Z0-9]{8}\.(?:js|mjs|css)$/;

export const createUiServer = (root, startChartEngine) => {
  const base = path.resolve(root);
  const gzipCache = new Map();

  const resolve = (urlPath) => {
    let decoded;
    try { decoded = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
    const file = path.resolve(base, `.${path.posix.normalize(`/${decoded}`)}`);
    if (file !== base && !file.startsWith(base + path.sep)) return null;
    return fs.existsSync(file) && fs.statSync(file).isFile() ? file : undefined;
  };

  return http.createServer((req, res) => {
    if (req.url === CHART_ENGINE_START_PATH) {
      void handleChartEngineStart(req, res, startChartEngine);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    let file = resolve(req.url ?? '/');
    if (file === null) {
      res.writeHead(400).end();
      return;
    }
    // Client routes (/chart, /settings…) get the app shell; a missing asset is a real 404.
    if (file === undefined) {
      // Path only: the dots of ?signalKHost=192.168.1.43 are not a file extension.
      if (path.extname((req.url ?? '').split('?')[0]).length > 0) {
        res.writeHead(404).end();
        return;
      }
      file = path.join(base, 'index.html');
    }
    const ext = path.extname(file);
    const headers = {
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : HASHED.test(file) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    };
    let body = fs.readFileSync(file);
    if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      const key = `${file}:${fs.statSync(file).mtimeMs}`;
      if (!gzipCache.has(key)) gzipCache.set(key, zlib.gzipSync(body));
      body = gzipCache.get(key);
      headers['Content-Encoding'] = 'gzip';
      headers.Vary = 'Accept-Encoding';
    }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  });
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const root = process.env.OMI_UI_DIST ?? path.join(repo, 'marine-instrumentation-ui', 'dist', 'marine-instrumentation-ui', 'browser');
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    console.error(`[serve-ui] No build at ${root}: run "npm run build:ui" first.`);
    process.exit(1);
  }
  const host = process.env.OMI_UI_HOST ?? '0.0.0.0';
  const port = Number(process.env.OMI_UI_PORT ?? 4200);
  createUiServer(root).listen(port, host, () => console.log(`[serve-ui] ${root} on http://${host}:${port}`));
}
