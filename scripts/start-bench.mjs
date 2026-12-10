#!/usr/bin/env node
// One command for the test bench: Signal K (Docker), the sim autopilot, the simulation bench, the chart
// engine and the UI, then waits until each one answers.
//   npm run bench                              autopilot sim + bench + UI; pick a scenario in Diagnostics
//   npm run bench -- --scenario full-sensor    start that scenario now
//   npm run bench -- --no-ui                   everything except the Angular dev server and the chart engine
//   npm run bench -- --stop                    stop what this launcher started (Signal K keeps running)
// The sim autopilot always publishes its own simulated boat, so it is not started for a `data`
// scenario: two sources for heading/position would fight over the same gauges.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const windows = process.platform === "win32";
const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const SERVICES = {
  autopilot: { url: "http://127.0.0.1:3990/", pid: ".omi-bench-autopilot.pid", log: ".omi-bench-autopilot.log" },
  bench: { url: "http://localhost:4100/health", pid: ".omi-bench-simulator.pid", log: ".omi-bench-simulator.log" },
  charts: { url: "http://localhost:8088/health", pid: ".omi-bench-charts.pid", log: ".omi-bench-charts.log" },
  ui: { url: "http://localhost:4200/", pid: ".omi-bench-ui.pid", log: ".omi-bench-ui.log" },
};
const SIGNALK_URL = "http://localhost:3000/signalk";

const log = (message) => console.log(`[bench] ${message}`);

const readPid = (service) => {
  const file = join(root, service.pid);
  if (!existsSync(file)) return null;
  const pid = Number(readFileSync(file, "utf8"));
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
};

const answers = async (url) => {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2_000) })).ok;
  } catch {
    return false;
  }
};

const waitFor = async (name, url, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await answers(url)) return true;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  log(`${name} did not answer at ${url} within ${timeoutMs / 1000}s`);
  return false;
};

const TSX = join(root, "node_modules", "tsx", "dist", "cli.mjs");
const NG = join(root, "node_modules", "@angular", "cli", "bin", "ng.js");

// Node is spawned directly, not through npm: on Windows an npm wrapper leaves the log file empty.
const startDetached = (name, service, cwd, nodeArgs, env) => {
  const logPath = join(root, service.log);
  const fd = openSync(logPath, "a");
  const child = spawn(process.execPath, nodeArgs, {
    cwd,
    detached: true,
    windowsHide: true,
    stdio: ["ignore", fd, fd],
    env: { ...process.env, ...env },
  });
  child.unref();
  closeSync(fd);
  writeFileSync(join(root, service.pid), String(child.pid), "utf8");
  log(`${name} pid=${child.pid} log=${logPath}`);
};

const stopAll = () => {
  for (const [name, service] of Object.entries(SERVICES)) {
    const pid = readPid(service);
    if (pid) {
      // Stop the whole process tree (tsx and ng start children of their own).
      if (windows) spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(-pid, "SIGTERM");
      log(`stopped ${name} (pid ${pid})`);
    }
    rmSync(join(root, service.pid), { force: true });
  }
};

/** AP_API_TOKEN from config/omi.env, else a bench token kept in .omi-bench-token so restarts agree. */
const commandToken = () => {
  const envFile = join(root, "config", "omi.env");
  const configured = existsSync(envFile) ? /^AP_API_TOKEN=(.*)$/m.exec(readFileSync(envFile, "utf8"))?.[1]?.trim() : "";
  if (configured) return { token: configured, source: "config/omi.env" };
  const file = join(root, ".omi-bench-token");
  if (!existsSync(file)) writeFileSync(file, randomBytes(16).toString("hex"), "utf8");
  return { token: readFileSync(file, "utf8").trim(), source: ".omi-bench-token" };
};

/** id -> mode, from the simulator's own preset list. */
const scenarioModes = () => {
  const result = spawnSync(
    process.execPath,
    [TSX, "marine-simulation-platform/src/cli/index.ts", "list-scenarios"],
    { cwd: root, encoding: "utf8" },
  );
  if (result.status !== 0) throw new Error(`cannot list scenarios: ${result.stderr}`);
  return new Map(
    result.stdout
      .trim()
      .split("\n")
      .map((line) => line.split("\t"))
      .map(([id, mode]) => [id, mode]),
  );
};

if (args.includes("--stop")) {
  stopAll();
  process.exit(0);
}

const scenario = option("--scenario");
let needsAutopilot = true;
if (scenario) {
  const modes = scenarioModes();
  if (!modes.has(scenario)) {
    console.error(`[bench] unknown scenario "${scenario}". Available: ${[...modes.keys()].join(", ")}`);
    process.exit(1);
  }
  needsAutopilot = modes.get(scenario) === "closed-loop";
}

const { token, source } = commandToken();

execFileSync("docker", ["compose", "up", "-d"], { cwd: join(root, "signalk-runtime"), stdio: "inherit", windowsHide: true });
const ok = { signalk: await waitFor("Signal K", SIGNALK_URL, 60_000) };

if (needsAutopilot) {
  if (readPid(SERVICES.autopilot) || (await answers(SERVICES.autopilot.url))) log("autopilot already running");
  else
    startDetached("autopilot (sim)", SERVICES.autopilot, join(root, "marine-autopilot-engine"), [TSX, "src/cli.ts"], {
      AP_MOTOR_BACKEND: "sim",
      AP_SENSOR_BACKEND: "sim",
      AP_API_TOKEN: token,
    });
  // A closed-loop run resets the autopilot's bench as it starts, so the autopilot must answer first.
  ok.autopilot = await waitFor("autopilot", SERVICES.autopilot.url, 90_000);
} else if (readPid(SERVICES.autopilot)) {
  log(`warning: the sim autopilot from an earlier bench is still running and publishes its own boat; "${scenario}" will mix with it. Run with --stop first.`);
}

if (readPid(SERVICES.bench) || (await answers(SERVICES.bench.url))) {
  log(`simulation bench already running${scenario ? `; start "${scenario}" from Diagnostics, or --stop first` : ""}`);
} else {
  startDetached(
    "simulation bench",
    SERVICES.bench,
    join(root, "marine-simulation-platform"),
    [TSX, "src/cli/index.ts", "bench", "--host", "http://localhost:3000", ...(scenario ? ["--scenario", scenario] : [])],
    { AP_API_TOKEN: token },
  );
}

const withUi = !args.includes("--no-ui");
if (withUi) {
  if (readPid(SERVICES.charts) || (await answers(SERVICES.charts.url))) log("chart engine already running");
  else startDetached("chart engine", SERVICES.charts, join(root, "marine-chart-engine"), [TSX, "src/server.ts"], {});
  if (readPid(SERVICES.ui) || (await answers(SERVICES.ui.url))) log("UI already running");
  else {
    // What `npm run start:lan` does: its prestart (MapLibre worker, contract build), then ng serve.
    execFileSync(windows ? "npm.cmd" : "npm", ["run", "prestart:lan", "-w", "marine-instrumentation-ui"], { cwd: root, stdio: "inherit", shell: windows });
    startDetached("UI", SERVICES.ui, join(root, "marine-instrumentation-ui"), [NG, "serve", "--host", "0.0.0.0", "--port", "4200", "--allowed-hosts"], {});
  }
}

ok.bench = await waitFor("simulation bench", SERVICES.bench.url, 90_000);
if (withUi) ok.charts = await waitFor("chart engine", SERVICES.charts.url, 60_000);
if (withUi) ok.ui = await waitFor("UI", SERVICES.ui.url, 240_000);

log(`Signal K   ${SIGNALK_URL}`);
if (needsAutopilot) log(`Autopilot  ${SERVICES.autopilot.url}  token from ${source}: ${token}  (UI: Settings → Connections)`);
log(`Bench      ${SERVICES.bench.url}${scenario ? `  running "${scenario}"` : ""}`);
if (withUi) log(`Charts     ${SERVICES.charts.url}`);
if (withUi) log(`UI         ${SERVICES.ui.url}`);
const failed = Object.entries(ok).filter(([, up]) => !up).map(([name]) => name);
if (failed.length > 0) {
  console.error(`[bench] not ready: ${failed.join(", ")} (see the .omi-bench-*.log files)`);
  process.exit(1);
}
log("ready");
