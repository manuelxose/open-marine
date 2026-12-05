#!/usr/bin/env node
/**
 * OMI — single entry point for Pico 2 / MD30C motor, HIL and production autopilot hardware.
 *
 * Replaces the per-action scripts/pico2/*.ps1 wrappers with subcommands:
 *   node scripts/pico2-control.mjs <area> <action> [--flags]
 *   npm run pico2 -- motor status
 *
 * Windows runs the actions over SSH against the Raspberry Pi that owns the Pico 2 serial port
 * (`--ssh-host`, default omi-raspberry-lan). On the Raspberry Pi itself (Linux) the bash
 * controllers in scripts/pico2/ are executed directly, so the serial port is never shared.
 *
 * Hardware is required for every action except `led`, `watchdog test`, `motor status|stop|preflight`
 * and the `state` readers. Without a Pico 2 there is nothing real to verify: the runner reports the
 * unavailable Pi/SSH dependency instead of pretending the action ran.
 */
import { spawn } from 'node:child_process';
import { platform } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const isWindows = platform() === 'win32';
const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const PICO_REMOTE = '~/open-marine/marine-autopilot-engine/pico2';
const PYTHON = '~/.venvs/pico-tools/bin/python';
const PICO_CLI = `${PYTHON} ${PICO_REMOTE}/pico_motor_cli.py`;
const LOCK_FILE = '/tmp/omi-pico2-control.lock';

const ACTIONS = {
  led: {
    on: (f) => ({ remote: `led-on --duty ${int(f, 'duty', 100, 1, 100)}`, noDriver: true }),
    fade: (f) => ({ remote: `fade --cycles 3 --seconds ${int(f, 'seconds', 4, 1, 30)}`, noDriver: true }),
    steps: (f) => ({ remote: `steps --seconds ${int(f, 'seconds', 2, 1, 30)}`, noDriver: true }),
    blink: () => ({ remote: 'blink --count 10', noDriver: true }),
    off: { remote: 'stop' },
  },
  motor: {
    status: { remote: 'status' },
    stop: { remote: 'stop', stopSupervisors: true },
    preflight: (f) => ({ remote: `preflight --profile ${choice(f, 'profile', 'production', ['motor-commissioning', 'hil-motor', 'production'])}` }),
    pulse: (f) => ({ remote: `motor-pulse ${direction(f)}`, motorSafe: true }),
    ramp: (f) => ({ remote: `motor-ramp ${direction(f)}`, motorSafe: true }),
    'safety-test': (f) => ({ remote: `safety-test --seconds ${int(f, 'seconds', 15, 5, 30)}`, motorSafe: true }),
    'current-test': { remote: 'current-test', motorSafe: true },
    'current-calibrate': (f) => ({
      remote: `calibrate-current --volts-per-amp ${decimal(f, 'volts-per-amp', undefined, 0.000001, 3.3)} --limit-amps ${decimal(f, 'limit-amps', 10, 0.1, 10)}`,
    }),
    deploy: (f) => ({
      deploy: {
        profile: choice(f, 'profile', 'bench-led', ['bench-led', 'bench-motor', 'motor-commissioning', 'hil-motor', 'production']),
        maxDuty: int(f, 'max-duty', 10, 1, 20),
        estop: flag(f, 'bench-estop-configured'),
      },
    }),
  },
  bench: {
    preflight: { remote: 'bench-preflight' },
    pulse: (f) => ({
      remote: `bench-pulse ${direction(f)} --duty ${int(f, 'duty', 5, 1, 20)} --milliseconds ${int(f, 'milliseconds', 800, 50, 1000)}`,
      benchConfirm: true,
    }),
    'direction-test': { remote: 'bench-direction-test', benchConfirm: true },
    ramp: (f) => ({ remote: `bench-ramp ${direction(f)}`, benchConfirm: true }),
    stop: { remote: 'bench-stop' },
  },
  watchdog: {
    test: { remote: 'watchdog-test', noDriver: true },
    'bench-test': { remote: 'bench-watchdog-test', benchConfirm: true },
  },
  hil: {
    status: { bash: 'hil-control.sh status' },
    start: { bash: 'hil-control.sh start --confirm-physical-motor', confirm: 'physical-motor' },
    engage: { bash: 'hil-control.sh engage' },
    disengage: { bash: 'hil-control.sh disengage' },
    'heading-change': (f) => ({ bash: `hil-control.sh heading-change ${decimal(f, 'degrees', undefined, -180, 180)}` }),
    stop: { bash: 'hil-control.sh stop' },
  },
  production: {
    status: { bash: 'production-control.sh status' },
    start: { bash: 'production-control.sh start --confirm-physical-motor', confirm: 'physical-motor' },
    stop: { bash: 'production-control.sh stop' },
  },
};

const USAGE = `Usage: node scripts/pico2-control.mjs <area> <action> [--flag value]

  led        on [--duty N] | fade [--seconds N] | steps [--seconds N] | blink | off
  motor      status | stop | preflight [--profile P] | pulse | ramp | safety-test | current-test
             | current-calibrate --volts-per-amp V [--limit-amps A] | deploy [--profile P]
             | live [--motor P] [--sensors P]
  bench      preflight | pulse [--duty N] [--milliseconds N] | direction-test | ramp | stop
  watchdog   test | bench-test
  hil        status | start --confirm-physical-motor | engage | disengage | heading-change --degrees D | stop
  production status | start --confirm-physical-motor | stop

Flags: --direction port|starboard (default starboard), --ssh-host HOST (default omi-raspberry-lan),
       --confirm-physical-motor, --confirm-bench-motor, --confirm-motor-safe,
       --motor sim|serial|hil (default sim), --sensors signalk|sim (default signalk).`;

class UsageError extends Error {}

/** Minimal flag parser: `--flag value`, `--flag=value` and boolean `--flag`. */
const parseFlags = (argv) => {
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) throw new UsageError(`Unexpected argument "${token}".`);
    const body = token.slice(2);
    const equals = body.indexOf('=');
    if (equals >= 0) {
      flags[body.slice(0, equals)] = body.slice(equals + 1);
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[body] = next;
      index += 1;
    } else {
      flags[body] = true;
    }
  }
  return flags;
};

const flag = (flags, name) => Boolean(flags[name]);
const int = (flags, name, fallback, min, max) => {
  const raw = flags[name];
  if (raw === undefined) {
    if (fallback === undefined) throw new UsageError(`--${name} is required.`);
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) throw new UsageError(`--${name} must be an integer between ${min} and ${max}.`);
  return value;
};
const decimal = (flags, name, fallback, min, max) => {
  const raw = flags[name];
  if (raw === undefined) {
    if (fallback === undefined) throw new UsageError(`--${name} is required.`);
    return String(fallback);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) throw new UsageError(`--${name} must be a number between ${min} and ${max}.`);
  return String(value);
};
const choice = (flags, name, fallback, allowed) => {
  const value = flags[name] === undefined ? fallback : String(flags[name]);
  if (!allowed.includes(value)) throw new UsageError(`--${name} must be one of ${allowed.join('|')}.`);
  return value;
};
const direction = (flags) => choice(flags, 'direction', 'starboard', ['port', 'starboard']);

const run = (command, args) =>
  new Promise((resolveRun) => {
    const child = spawn(command, args, { cwd: projectRoot, stdio: 'inherit', shell: false });
    child.on('error', (error) => {
      if (error.code === 'ENOENT') {
        console.error(`[pico2] ${command} not found on this host; Pico 2 control needs the Raspberry Pi or an SSH client.`);
        resolveRun(2);
        return;
      }
      console.error(`[pico2] cannot start ${command}: ${error.message}`);
      resolveRun(1);
    });
    child.on('exit', (code, signal) => resolveRun(code ?? (signal ? 1 : 0)));
  });

const ssh = (host, remoteCommand) => run('ssh', [host, remoteCommand]);
const bash = (script, args = []) => run('bash', [join(projectRoot, 'scripts', 'pico2', script), ...args]);
const picoRemote = (prefix, command) => `${PICO_CLI}${prefix ? ' ' + prefix : ''} ${command}`;

/** Deploy needs the repository files, not only SSH: the Pi does not have this working copy. */
const deploy = async (host, spec) => {
  const localDir = join(projectRoot, 'marine-autopilot-engine', 'pico2');
  const prepared = await run('ssh', [host, `mkdir -p ${PICO_REMOTE}/profiles`]);
  if (prepared !== 0) return prepared;
  const files = ['main.py', 'motor_policy.py', 'pico_motor_cli.py', 'build_config.py', 'install.sh'].map((file) => join(localDir, file));
  const copied = await run('scp', [...files, join(localDir, 'profiles', '*.py'), `${host}:${PICO_REMOTE}/`]);
  if (copied !== 0) return copied;
  const installed = await run('ssh', [host, `cd ${PICO_REMOTE} && bash install.sh ${spec.profile} ${spec.maxDuty} ${spec.estop ? 1 : 0}`]);
  return installed;
};

/** Start the autopilot engine in the foreground under the shared control lock. */
const startSerialEngine = (environment) => {
  const exports = Object.entries(environment)
    .map(([key, value]) => `${key}=${value}`)
    .join(' ');
  const startScript = join(projectRoot, 'scripts', 'start-autopilot.sh');
  return run('bash', ['-c', `exec 9>"${LOCK_FILE}"; flock -n 9 || { echo "[pico2] another process controls the Pico 2 serial port." >&2; exit 1; }; ${exports}; exec bash "${startScript}"`]);
};

/** Run the Pico CLI on the Pi under the shared control lock; returns its exit code. */
const picoCli = (prefix, command) => {
  const localCli = join(projectRoot, 'marine-autopilot-engine', 'pico2', 'pico_motor_cli.py');
  const cli = `${PYTHON} ${localCli}${prefix ? ' ' + prefix : ''} ${command}`;
  return run('bash', ['-c', `exec 9>"${LOCK_FILE}"; flock -w 5 9 || { echo "[pico2] another process controls the Pico 2 serial port." >&2; exit 1; }; ${cli}`]);
};

const main = async (argv) => {
  const [area, action, ...rest] = argv;
  if (!area || area === '--help' || area === '-h') {
    console.log(USAGE);
    return area ? 0 : 2;
  }
  const areaActions = ACTIONS[area];
  if (!areaActions) throw new UsageError(`Unknown area "${area}".`);
  if (!action || action === '--help' || action === '-h') {
    console.log(USAGE);
    return action ? 0 : 2;
  }
  const entry = areaActions[action];
  if (!entry) throw new UsageError(`Unknown action "${action}" for "${area}".`);
  const flags = parseFlags(rest);
  const host = flags['ssh-host'] === undefined ? 'omi-raspberry-lan' : String(flags['ssh-host']);
  const spec = typeof entry === 'function' ? entry(flags) : entry;

  if (spec.confirm === 'physical-motor' && !flag(flags, 'confirm-physical-motor')) {
    throw new UsageError(`"${area} ${action}" moves a real motor: pass --confirm-physical-motor after checking the fuse, E-stop and mechanism.`);
  }

  if (spec.deploy) {
    if (!isWindows) throw new UsageError('Deploy runs from Windows over SSH; on the Pi run marine-autopilot-engine/pico2/install.sh directly.');
    return deploy(host, spec.deploy);
  }

  // `motor live` runs the autopilot engine against the Pico 2 serial port in the foreground.
  if (area === 'motor' && action === 'live') {
    const motor = choice(flags, 'motor', 'sim', ['sim', 'serial', 'hil']);
    const sensors = choice(flags, 'sensors', 'signalk', ['signalk', 'sim']);
    const environment = {
      AP_MOTOR_BACKEND: motor,
      AP_SENSOR_BACKEND: sensors,
      AP_API_PORT: String(int(flags, 'api-port', 3990, 1, 65535)),
    };
    if (motor !== 'sim') environment.AP_SERIAL_PORT = `${PYTHON} ${PICO_REMOTE}/pico_motor_cli.py`;
    console.log(`[pico2] starting autopilot engine (motor=${motor}, sensors=${sensors})`);
    if (isWindows) return ssh(host, `exec bash ~/open-marine/scripts/start-autopilot.sh`);
    return startSerialEngine(environment);
  }

  if (spec.bash) {
    if (isWindows) return ssh(host, `bash ~/open-marine/scripts/pico2/${spec.bash}`);
    return bash(spec.bash);
  }

  const prefix = [
    spec.noDriver ? '--confirm-no-driver' : '',
    spec.motorSafe ? '--confirm-motor-safe' : '',
    spec.benchConfirm && flag(flags, 'confirm-bench-motor') ? '--confirm-bench-motor' : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (isWindows) return ssh(host, picoRemote(prefix, spec.remote));

  const answer = await picoCli(prefix, spec.remote);
  if (answer === 0 || !spec.stopSupervisors) return answer;
  // `motor stop` must also stop the HIL/production supervisors before the Pico answers.
  const production = await bash('production-control.sh stop');
  if (production === 0) return production;
  return bash('hil-control.sh stop');
};

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  if (error instanceof UsageError) {
    console.error(`[pico2] ${error.message}\n\n${USAGE}`);
    process.exitCode = 2;
  } else {
    console.error(`[pico2] failed: ${error.message}`);
    process.exitCode = 1;
  }
}

