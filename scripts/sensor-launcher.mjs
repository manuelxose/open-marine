#!/usr/bin/env node
/**
 * OMI — single cross-platform sensor launcher.
 *
 * Replaces per-sensor start-*.sh / start-*.ps1 pairs with one entry point per capability:
 *   node scripts/sensor-launcher.mjs <ais|imu|gps|wind|autopilot> [args]
 *   npm run start:ais | start:imu | start:gps | start:wind | start:autopilot
 *
 * Behaviour is preserved from the per-platform scripts it replaces:
 *   - config/omi.env (or OMI_CONFIG_FILE) is loaded without overriding real environment variables;
 *   - sensor publishers (imu, gps, wind) are Python scripts that only exist for a Raspberry Pi
 *     with serial/I2C hardware;
 *   - AIS needs tools/ais-catcher plus an RTL-SDR receiver;
 *   - the autopilot engine runs on any host (sim or serial motor backend).
 *
 * Exit codes: 0 when the sensor ran or was a normally skipped run; the sensor's own non-zero code
 * when it ran and failed; 2 when the command is invalid or hardware is unavailable here.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { platform } from 'node:os';

const SENSORS = ['ais', 'imu', 'gps', 'wind', 'autopilot'];
const EXIT_USAGE = 2;

const isWindows = platform() === 'win32';
const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const scriptArgs = process.argv.slice(3);
const sensor = process.argv[2];

if (!sensor || !SENSORS.includes(sensor)) {
  console.error(`Usage: node scripts/sensor-launcher.mjs <${SENSORS.join('|')}> [args...]`);
  console.error('Windows: sensor publishers (imu, gps, wind) and AIS need the Raspberry Pi.');
  process.exit(EXIT_USAGE);
}

const log = (tag, message) => console.log(`[${tag}] ${message}`);
const fail = (tag, lines) => {
  for (const line of lines) console.error(`[${tag}] ${line}`);
  process.exit(EXIT_USAGE);
};

/** Load KEY=VALUE pairs from config/omi.env, never overriding an existing environment variable. */
const loadConfig = () => {
  const configured = process.env.OMI_CONFIG_FILE || join(projectRoot, 'config', 'omi.env');
  const file = resolve(projectRoot, configured);
  const values = {};
  if (!existsSync(file)) return values;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    if (/^".*"$/.test(value) || /^'.*'$/.test(value)) value = value.slice(1, -1);
    if (process.env[match[1]] === undefined) values[match[1]] = value;
  }
  return values;
};

const config = loadConfig();
const setting = (name, fallback) => process.env[name] ?? config[name] ?? fallback;
const truthy = (value) => ['1', 'true', 'yes'].includes(String(value).toLowerCase());

const run = (command, args, options = {}) =>
  new Promise((resolveRun) => {
    const child = spawn(command, args, { cwd: projectRoot, stdio: 'inherit', shell: false, ...options });
    child.on('error', (error) => {
      // Node cannot spawn .cmd/.bat shims directly on Windows.
      if (error.code === 'EINVAL' && isWindows) {
        resolveRun(awaitShell(command, args, options));
        return;
      }
      console.error(`[OMI] cannot start ${command}: ${error.message}`);
      resolveRun(127);
    });
    child.on('exit', (code, signal) => resolveRun(code ?? (signal ? 1 : 0)));
  });

const awaitShell = (command, args, options) =>
  new Promise((resolveRun) => {
    const child = spawn(command, args, { cwd: projectRoot, stdio: 'inherit', shell: true, ...options });
    child.on('error', (error) => {
      console.error(`[OMI] cannot start ${command}: ${error.message}`);
      resolveRun(127);
    });
    child.on('exit', (code, signal) => resolveRun(code ?? (signal ? 1 : 0)));
  });

const requirePythonPublisher = (tag, publisher) => {
  if (!existsSync(publisher)) {
    fail(tag, [`Publisher not found: ${publisher}`, 'Run scripts/init.sh on the Raspberry Pi first.']);
  }
  if (isWindows) {
    fail(tag, [
      `start:${sensor} needs a Raspberry Pi (serial/I2C devices such as /dev/ttyUSB* or /dev/i2c-1).`,
      'Nothing was started on Windows. Run it on the Raspberry Pi with the launcher below,',
      `or from a Pi shell where start-${sensor}.sh exists: node scripts/sensor-launcher.mjs ${sensor}`,
    ]);
  }
};

const startPublisher = async (tag, publisherPath) => {
  requirePythonPublisher(tag, publisherPath);
  const free = scriptArgs.indexOf('--');
  const forward = free >= 0 ? scriptArgs.slice(free + 1) : scriptArgs;
  return run('python3', [publisherPath, ...forward]);
};

const startAis = async () => {
  const binary = join(projectRoot, 'tools', 'ais-catcher', isWindows ? 'AIS-catcher.exe' : 'AIS-catcher');
  const tag = 'AIS';
  if (!existsSync(binary)) {
    fail(tag, [`AIS-catcher not found: ${binary}`, 'Run scripts/init.sh on the Raspberry Pi (it downloads AIS-catcher), then start the AIS service there.']);
  }
  const ppm = setting('AIS_PPM', '-50');
  const gain = setting('AIS_GAIN', '33');
  const host = setting('AIS_HOST', '127.0.0.1');
  const port = setting('AIS_PORT', '10110');
  let device = '0';
  if (!isWindows) {
    // Pick the connected RTL-SDR receiver; without one the service stops without opening ports.
    const listing = await new Promise((resolveListing) => {
      const child = spawn(binary, ['-l'], { cwd: projectRoot, shell: false });
      let output = '';
      child.stdout?.on('data', (chunk) => (output += chunk));
      child.stderr?.on('data', (chunk) => (output += chunk));
      child.on('error', () => resolveListing(''));
      child.on('exit', () => resolveListing(output));
    });
    const match = listing
      .split(/\r?\n/)
      .map((line) => /^\s*(\d+):.*(RTL-SDR|RTL28[0-9A-Z]*|R820T|R828D|Realtek)/i.exec(line))
      .find(Boolean);
    if (!match) {
      log(tag, 'No RTL-SDR receiver detected; nothing started and no ports opened.');
      return 0;
    }
    device = match[1];
    log(tag, `RTL-SDR detected as device ${device}.`);
  }
  log(tag, `Starting AIS-catcher -> UDP ${host}:${port} (PPM=${ppm}, GAIN=${gain})`);
  return run(binary, ['-d:' + device, '-gr', 'TUNER', String(gain), 'RTLAGC', 'off', '-p', String(ppm), '-u', host, String(port), '-v', '2', ...scriptArgs]);
};

const startAutopilot = async () => {
  const tag = 'autopilot';
  const engineDir = join(projectRoot, 'marine-autopilot-engine');
  const built = existsSync(join(engineDir, 'dist', 'cli.js'));
  const environment = { ...process.env };
  for (const [key, value] of Object.entries(config)) environment[key] = value;
  environment.AP_MOTOR_BACKEND = environment.AP_MOTOR_BACKEND || 'sim';
  environment.AP_SENSOR_BACKEND = environment.AP_SENSOR_BACKEND || 'signalk';
  log(tag, `starting engine (${built ? 'dist' : 'tsx'}, motor=${environment.AP_MOTOR_BACKEND}, sensors=${environment.AP_SENSOR_BACKEND})`);
  const npmCommand = 'npm';  return built
    ? run(npmCommand, ['--prefix', engineDir, 'start', ...scriptArgs], { env: environment })
    : run(npmCommand, ['--prefix', engineDir, 'run', 'dev', '--', ...scriptArgs], { env: environment });
};

const handlers = {
  imu: () => startPublisher('IMU', join(projectRoot, 'marine-sensor-gateway', 'rpi', 'omi-imu', '02_publish_signalk.py')),
  gps: () => startPublisher('GPS', join(projectRoot, 'marine-sensor-gateway', 'rpi', 'omi-imu', '02_publish_gps_signalk.py')),
  wind: () => startPublisher('WIND', join(projectRoot, 'marine-sensor-gateway', 'rpi', 'wind', '03_publish_wind_signalk.py')),
  ais: startAis,
  autopilot: startAutopilot,
};

try {
  process.exitCode = await handlers[sensor]();
} catch (error) {
  console.error(`[OMI] ${sensor} launcher failed: ${error.message}`);
  process.exitCode = 1;
}
