// Starts the chart engine when the UI asks: a browser cannot, so the server that serves the UI does it
// (serve-ui.mjs on the Raspberry, marine-instrumentation-ui/proxy.conf.mjs under `ng serve`).
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

export const CHART_ENGINE_START_PATH = '/api/chart-engine/start';

const HEALTH_URL = 'http://localhost:8088/health';
const SYSTEMD_UNIT = '/etc/systemd/system/omi-charts.service';
const START_TIMEOUT_MS = 60_000;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const answers = () => fetch(HEALTH_URL, { signal: AbortSignal.timeout(2_000) }).then((res) => res.ok, () => false);

/** Detached, so restarting the UI server does not take the charts down. Same pid and log files as `npm run init`. */
const spawnEngine = () => {
  const log = fs.openSync(path.join(root, '.omi-charts.log'), 'a');
  const child = spawn(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'src/server.ts'], {
    cwd: path.join(root, 'marine-chart-engine'),
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
    // Without it the engine would take the UI server's PORT.
    env: { ...process.env, CHART_ENGINE_PORT: '8088' },
  });
  fs.closeSync(log);
  child.unref();
  if (child.pid) fs.writeFileSync(path.join(root, '.omi-charts.pid'), String(child.pid));
  return new Promise((_resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`The chart engine stopped while starting (code ${code}). See .omi-charts.log.`)));
  });
};

const waitUntilReady = async () => {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await answers()) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`The chart engine did not answer within ${START_TIMEOUT_MS / 1000} s.`);
};

const launch = async () => {
  if (await answers()) return;
  if (fs.existsSync(SYSTEMD_UNIT)) {
    // Allowed without a password by deploy/polkit/49-omi-charts.rules.
    await promisify(execFile)('systemctl', ['--no-ask-password', 'start', 'omi-charts.service']);
    await waitUntilReady();
  } else {
    await Promise.race([waitUntilReady(), spawnEngine()]);
  }
};

let starting = null;
/** Resolves once the engine answers; callers that arrive meanwhile share the same start. */
export const startChartEngine = () => (starting ??= launch().finally(() => { starting = null; }));

/** Only the UI's own pages may ask: another site's page could otherwise post here from the same browser. */
const fromOwnPage = (req) => {
  try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; }
};

export const handleChartEngineStart = async (req, res, start = startChartEngine) => {
  const reply = (status, body, headers = {}) =>
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(body));
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' }, { Allow: 'POST' });
  if (!fromOwnPage(req)) return reply(403, { error: 'forbidden_origin' });
  try {
    await start();
    reply(200, { status: 'online' });
  } catch (error) {
    console.error(`[chart-engine] ${error.message}`);
    reply(503, { error: 'chart_engine_start_failed', message: error.message });
  }
};
