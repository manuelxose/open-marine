# MAREA NAV

MAREA NAV (repository and internal packages: `open-marine`, `@omi/*`) is a local/LAN marine navigation stack for a Raspberry Pi or development workstation. The Raspberry runs the runtime services; tablets and laptops on board open the Angular UI in a browser.

## Runtime Services

| Service | Default port | Purpose |
|---|---:|---|
| Signal K | 3000 | Marine data bus and WebSocket stream |
| UI | 4200 in dev, systemd/nginx in Raspberry deployments | Angular chart and instruments UI |
| Autopilot engine | 3990 | Autopilot command API and state machine. Reads are open; commands need `Authorization: Bearer $AP_API_TOKEN` (set it in `config/omi.env` and in the UI under Settings > Connections) |
| Simulation platform | 4100 | Isolated simulation and scenario orchestration (`bench` mode) |
| Chart engine | 8088 | Local nautical chart catalog, import jobs, raster/vector tiles |

## Quick start

```bash
npm ci
npm run init                 # cross-platform bootstrap (init.ps1 on Windows, init.sh on Linux)
npm run build
npm test
npm run lint
npm run start:ui             # Angular UI on 0.0.0.0:4200
npm run status               # running services snapshot
```

## Command table

Every npm script below was executed on this workstation while consolidating the scripts (Windows 11, Node 24). `PASS` means it ran here and exited 0; `NA here` means it is correct and documented but needs hardware, WSL or another platform, so it could not run here. Exit codes are the real ones.

### Build, test and lint

| Command | What it does | Status |
|---|---|---|
| `npm run build` | Builds all 6 workspaces (contract, gateway, simulation, UI, autopilot, charts) | PASS, exit 0 |
| `npm test` | Runs `scripts/run-tests.mjs`: every workspace that has tests, honest 0/1 exit | PASS, exit 0 (5 workspaces with tests + gateway declared `test:no-tests`) |
| `npm run test:all` | Same harness, used by `npm test` | PASS, exit 0 |
| `npm run test:contract` | `@omi/marine-data-contract` vitest suite | PASS, exit 0 (3 tests) |
| `npm run test:gateway` | `marine-sensor-gateway` (AIS forwarder; declares no TS test suite yet) | PASS, exit 0 (0 tests) |
| `npm run test:simulation` | `marine-simulation-platform` unit + integration | PASS, exit 0 (12 tests) |
| `npm run test:ui` | `marine-instrumentation-ui` headless vitest run | PASS, exit 0 (96 passed, 2 skipped) |
| `npm run test:autopilot` | `marine-autopilot-engine` PID, safety, HIL, serial tests | PASS, exit 0 (56 tests) |
| `npm run test:charts` | `marine-chart-engine` build + `node --test` | PASS, exit 0 (70 tests) |
| `npm run test:mc32` | MC-32 npm inventory: SBOM tests + lockfile digest check (in CI) | PASS, exit 0 (7 tests) |
| `npm run test:mc32:cross` | MC-32 contract tests against the embarcarte checkout; needs `MC32_EMBARCARTE_PATH` | Needs embarcarte (not in CI) |
| `npm run lint` | `lint:workspaces` + `lint:scripts` + `test:guardrails` | PASS, exit 0 |
| `npm run test:guardrails` | Colour-literal ratchet for the UI + every command documented in README/`docs/` exists | PASS, exit 0 (3 tests) |
| `npm run lint:workspaces` | ESLint per workspace, `tsc --noEmit` for charts | PASS, exit 0 |
| `npm run lint:scripts` | `node --check` over every `.mjs` in `scripts/` | PASS, exit 0 |
| `npm run format` | Prettier across workspaces | PASS (rewrites files; not run for verification) |

Tests need the native `better-sqlite3` binding. If `npm test` reports `Could not locate the bindings file`, run `npm rebuild better-sqlite3`. The `allowScripts` block in the root `package.json` keeps that build script enabled for `npm ci`.

### Individual builds

`build:contract`, `build:gateway`, `build:simulation`, `build:ui`, `build:autopilot`, `build:charts`. All are `npm run build -w <workspace>` wrappers (PASS through `npm run build`).

### Services and UI

| Command | What it does | Status |
|---|---|---|
| `npm run start:ui` | Angular dev server on `0.0.0.0:4200` (long-running) | PASS when started (long-running by design) |
| `npm run start:ui:local` | Angular dev server on localhost | PASS when started (long-running) |
| `npm run start:ui:prod` | Production UI build on `0.0.0.0:4200` (`scripts/serve-ui.mjs`, used by `omi-ui`; run `npm run build:ui` first) | PASS when started (long-running) |
| `npm run start:signalk` | `docker compose up -d` in `signalk-runtime/` | NA here (needs Docker) |
| `npm run stop:signalk` | `docker compose down` in `signalk-runtime/` | NA here (needs Docker) |
| `npm run logs:signalk` | Follows the Signal K container logs | NA here (needs Docker) |
| `npm run start:charts` | Chart engine server on 8088 (`npm run build` + `node --watch`) | PASS when started (long-running) |
| `npm run start:simulation-bench` | Simulation test bench on 4100 | PASS when started (long-running) |
| `npm run bench` | Test bench: Signal K (Docker), sim autopilot, simulation bench, chart engine and UI, waits until each answers; `-- --scenario <id>` starts a scenario (`full-sensor` lights every instrument), `-- --no-ui` | Needs Docker |
| `npm run bench:stop` | Stops what `npm run bench` started (Signal K keeps running) | — |
| `npm run status` | Prints configured services and their reachability | PASS, exit 0 |

### Sensors (one launcher, `scripts/sensor-launcher.mjs`)

| Command | What it does | Status |
|---|---|---|
| `npm run start:autopilot` | Autopilot engine (`dist` if built, else `tsx`) with `AP_MOTOR_BACKEND`/`AP_SENSOR_BACKEND` from `config/omi.env` | PASS here: engine reached STANDBY and the command API listened on :3990 (killed after verification). Logs Signal K `fetch failed` warnings until Signal K runs |
| `npm run start:ais` | AIS-catcher → UDP 10110, RTL-SDR device auto-detected on Linux | NA here: no `tools/ais-catcher` and no RTL-SDR. On Windows it exits 2 with that message instead of pretending |
| `npm run start:gps` | GPS publisher → Signal K from a serial receiver | NA here: needs the Raspberry Pi (`/dev/ttyUSB*`). Exits 2 with an actionable message on Windows |
| `npm run start:imu` | IMU publisher → Signal K over I2C (`/dev/i2c-1`) | NA here: needs the Raspberry Pi. Exits 2 with an actionable message on Windows |
| `npm run start:wind` | Wind publisher → Signal K from a serial anemometer | NA here: needs the Raspberry Pi. Exits 2 with an actionable message on Windows |

Windows `npm run start:ais|gps|imu|wind` now exits 2 (hardware unavailable) with the reason and the Raspberry Pi command to use. It no longer fails with an unconditional `exit 1` stub. The Raspberry Pi keeps service entry points `scripts/start-ais.sh`, `start-gps.sh`, `start-imu.sh`, `start-wind.sh` (referenced by the systemd units and `scripts/init.sh`) and `scripts/start-autopilot.sh` (used by the HIL and production controllers).

### Pico 2 / motor / HIL (one runner, `scripts/pico2-control.mjs`)

All Pico 2, motor, bench, HIL and production-hardware actions are subcommands of `npm run pico2 -- <area> <action> [--flags]`. From Windows the runner speaks SSH to the Raspberry Pi (`--ssh-host`, default `omi-raspberry-lan`); on the Pi it runs the bash controllers in `scripts/pico2/` directly. Full table: [marine-autopilot-engine/pico2/README.md](marine-autopilot-engine/pico2/README.md). Since MC-32 the engine refuses every non-`sim` motor backend ("Physical actuator operation is disabled pending independent safety verification"), so `hil start`, `production start` and `motor live --motor serial` stop at startup until that gate is lifted.

| Command | What it does | Status |
|---|---|---|
| `npm run pico2` | Prints the usage summary | PASS, exit 0 |
| `npm run pico2 -- motor deploy --profile P` | Copies firmware/profiles and installs profile `bench-led\|bench-motor\|motor-commissioning\|hil-motor\|production` | NA here: needs the Pi over SSH |
| `npm run pico2 -- led on\|fade\|steps\|blink\|off` | LED PWM bench tests, no motor hardware | NA here: needs the Pi over SSH |
| `npm run pico2 -- motor status\|stop\|preflight` | Pico CLI state, stop and profile preflight | NA here: needs the Pi over SSH (`ssh: connect to host 192.168.1.43 port 22: Connection timed out`) |
| `npm run pico2 -- motor pulse\|ramp\|safety-test\|current-test\|current-calibrate` | Motor actions with `--confirm-motor-safe` implied | NA here: needs the Pi and the wired motor |
| `npm run pico2 -- bench preflight\|pulse\|direction-test\|ramp\|stop` | Small DC motor bench tests (confirm flag required) | NA here: needs the Pi and the bench motor |
| `npm run pico2 -- watchdog test\|bench-test` | Heartbeat watchdog cut-off test | NA here: needs the Pi |
| `npm run pico2 -- hil start\|engage\|disengage\|heading-change\|stop\|status` | HIL autopilot session on API port 43990 | NA here: needs the Pi (`hil start` also requires `--confirm-physical-motor`) |
| `npm run pico2 -- production start\|stop\|status` | Production autopilot in STANDBY, motor stopped | NA here: needs the Pi |
| `npm run pico2 -- motor live --motor serial` | Runs the autopilot engine against the Pi serial port | NA here: needs the Pi |
| `npm run pico2:watchdog` | Shortcut for `pico2 -- watchdog` | Prints usage, exit 0 |

Every hardware action was validated only for argument handling, confirmations and refusal paths (exit 2 on a missing confirm or bad flag): **BLOCKED** for real hardware validation, because no Pico 2, ST3000 or wiring is attached to this workstation.

### Charts

| Command | What it does | Status |
|---|---|---|
| `npm run charts:import-mbtiles -- <args>` | Imports an MBTiles file into the chart catalog | Not run (requires a real MBTiles dataset as argument) |
| `npm run charts:convert-raster -- <args>` | Converts raster charts | NA here: needs Python chart tooling and input files |
| `npm run charts:convert-s57 -- <args>` | Converts S-57 cells | NA here: needs input cells |
| `npm run charts:sync-copernicus` | Downloads Copernicus marine data (Python) | NA here: needs Python + network credentials |
| `npm run charts:sync-coastal-mask` | Downloads the EMODnet coastal mask (Python) | NA here: needs Python + network |

### Deployment

| Command | What it does | Status |
|---|---|---|
| `npm run init` | `scripts/init-cross-platform.mjs` → `init.ps1` (Windows) / `init.sh` (Linux) | NA here for a full run: it installs system packages and downloads tools. `node --check` and the launcher dispatch are verified |
| `npm run migrate:raspberry` / `deploy:raspberry` | `scripts/migrate-to-raspberry-cross-platform.mjs` → the `.ps1`/`.sh` implementations | NA here: needs the target Raspberry Pi |
| `python scripts/raspberry-dhcp-probe.py` | Probes Raspberry DHCP addresses on the LAN | NA here: needs the LAN and Python |

## Raspberry Layout

Recommended production layout:

- Code: `/home/manu/open-marine`
- Persistent chart data: `/var/lib/open-marine/charts`
- Chart upload staging: `/var/lib/open-marine/chart-uploads`
- Chart cache: `/var/lib/open-marine/chart-cache`

Large MBTiles and bathymetry datasets should live on USB/SSD storage mounted or bind-mounted under `/var/lib/open-marine`. Do not store operational chart data inside the Git checkout.

## Script layout

| Path | Role |
|---|---|
| `scripts/sensor-launcher.mjs` | Only entry point for `ais`, `imu`, `gps`, `wind`, `autopilot` |
| `scripts/start-{ais,gps,imu,wind,autopilot}.sh` | Raspberry-side implementations the launcher and systemd units call |
| `scripts/init-cross-platform.mjs` | `npm run init`; dispatches to `init.ps1` / `init.sh` |
| `scripts/migrate-to-raspberry-cross-platform.mjs` | `npm run migrate:raspberry`; dispatches to `migrate-to-raspberry.ps1` / `.sh` |
| `scripts/pico2-control.mjs` | Only entry point for Pico 2, motor, bench, watchdog, HIL and production hardware |
| `scripts/pico2/{hil-control,production-control}.sh` | Raspberry-side controllers the Pico 2 runner executes |
| `scripts/run-tests.mjs` | Root `npm test` harness |
| `scripts/status.mjs` | `npm run status` |
| `scripts/start-bench.mjs` | `npm run bench`, `npm run bench:stop` |

A workspace declares its test policy in its own `package.json`: `test:headless` when it has tests, `test:no-tests` (+ a `test:no-tests:reason`) when it does not. `npm test` fails if a workspace declares neither, and fails on the first workspace that exits non-zero.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — modules, ports, data flow, command security, layers and guardrails
- [Roadmap](docs/ROADMAP.md) — milestones M0–M8 and their status
- [Architecture decisions](docs/adr/) — ADR-001…004
- [Raspberry deployment](docs/RASPBERRY_DEPLOYMENT.md)
- [Nautical charts](docs/CHARTS.md)
- [Chart engine](marine-chart-engine/README.md)
- [Pico 2 motor bridge](marine-autopilot-engine/pico2/README.md)

S-63, oeSENC, encrypted charts, commercial chart decryption, and license bypass flows are intentionally not implemented.
