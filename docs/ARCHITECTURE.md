# Architecture

Open Marine Instrumentation (OMI) is a local/LAN marine stack. Sensors and engines publish to a
Signal K server; the Angular UI reads Signal K plus a few local HTTP services. One npm-workspaces
monorepo, one shared contract, no cross-package deep imports.

## Modules

```
                  marine-data-contract          types, Signal K PATHS, unit helpers
                           ▲                    (the only shared dependency)
     ┌──────────┬──────────┼───────────┬────────────────────┐
marine-sensor-  marine-simulation-  marine-autopilot-   marine-instrumentation-ui
gateway (AIS)   platform (:4100)    engine (:3990)      (Angular, :4200)
     │               │                   │                      │
     └───────────────┴───► Signal K (:3000) ◄──────────────────┘
                                                                │ HTTP
                                              marine-chart-engine (:8088)
                                              charts, tiles, environment/weather
```

| Workspace | Responsibility | Entry |
|---|---|---|
| `marine-data-contract` | Shared types, `PATHS`, quality flags, unit helpers (`KNOTS_TO_METERS_PER_SECOND`, `degToRad`…) | `src/index.ts` |
| `marine-sensor-gateway` | AIS forwarder (rtl-ais → Signal K). IMU/GPS/wind publishers are Python under `rpi/` | `src/cli.ts` |
| `marine-simulation-platform` | Deterministic scenarios, run API, SQLite history, closed-loop client | `src/cli/index.ts` |
| `marine-autopilot-engine` | Control loop, safety, motor backends (`sim`, `serial`, `hil`; only `sim` may start until the MC-32 gate is lifted), command API; Pico 2 firmware in `pico2/` | `src/cli.ts` |
| `marine-chart-engine` | Chart registry/import, WMS/XYZ proxy + cache, MBTiles tiles, environment/weather/tides | `src/server.ts` |
| `marine-instrumentation-ui` | Angular UI | `src/main.ts` |
| `deploy/systemd` | Raspberry systemd units | — |
| `scripts/` | Cross-platform launchers (`sensor-launcher.mjs`, `pico2-control.mjs`, `run-tests.mjs`, …) | — |

## Processes and ports

| Process | Port | Bind default | Started by | Health |
|---|---|---|---|---|
| Signal K server (Docker) | 3000 | all interfaces | `npm run start:signalk` | `/signalk` |
| Autopilot command API | 3990 | `127.0.0.1` (`AP_API_HOST`) | `npm run start:autopilot` | any `GET` returns status |
| Simulation bench API | 4100 | all interfaces | `npm run start:simulation-bench` | `/health` |
| Chart engine | 8088 | all interfaces | `npm run start:charts` | `/health` |
| UI (Angular dev server) | 4200 | LAN (`start:ui`) or localhost (`start:ui:local`) | `npm run start:ui` | — |

`npm run status` probes Signal K, the chart engine and the bench. Configuration is `config/omi.env` (copy of
`config/omi.env.example`); the UI keeps its endpoints per device in Settings → Connections.

## Data flow

```
sensors (GPS/IMU/wind: Python under rpi/, AIS: sensor-gateway) ─┐
simulation platform (live, or bench with SIMULATION_PUBLISH_SIGNALK≠0) ─┼─► Signal K :3000 ─► UI (WebSocket delta stream
autopilot engine (steering state)                                ─┘          + REST snapshots)
UI ──HTTP──► autopilot :3990 (commands)   UI ──HTTP──► chart engine :8088 (charts, tiles, weather, tides)
UI ──HTTP──► simulation bench :4100 (scenario catalogue and runs, diagnostics page only)
```

- **Signal K is the only instrument data bus** ([ADR-004](adr/ADR-004-single-data-bus.md)). Every
  value a gauge shows arrives as a Signal K path from `PATHS` in the contract, in SI units; the UI
  converts for display (`siToDisplayUnits`, `core/formatting`).
- Values carry quality (`quality.ts`); stale or missing data is shown as unavailable, never as zero.
- The chart engine serves geodata, not instrument data. Weather and tides are environment layers,
  not Signal K paths.

## Autopilot command security

[ADR-001](adr/ADR-001-autopilot-command-auth.md). Reads (`GET`) are open on the LAN. Every command
(`POST`/`PUT`) needs `Authorization: Bearer <AP_API_TOKEN>`; the comparison is a constant-time
digest compare. No configured token rejects every command; the CLI then prints a token valid for
that run only. The UI stores the token per device; the simulation bench and `hil-control.sh` read it
from `config/omi.env`. `requireSimulatedMotor` refuses any motor backend other than `sim` until an
independent safety verification lifts the gate. An HTTP stop never replaces the physical emergency
stop.

## Test bench

The simulation platform runs deterministic scenarios (`scenarios/presets.ts`). A bench run publishes
through Signal K like a real boat, so the UI under test is the production UI. Closed-loop scenarios
also drive the autopilot engine started with `AP_MOTOR_BACKEND=sim AP_SENSOR_BACKEND=sim` and the
same `AP_API_TOKEN`. `npm run bench` starts the whole bench; data scenarios (`full-sensor`, `motor-cruise`, `low-battery`)
run without the autopilot, whose sim publishes its own boat. See [WIND_GPS_DEMO.md](WIND_GPS_DEMO.md).

The diagnostics page lists only the scenarios the bench serves. Without the bench it says so; it has
no local scenario catalogue and writes nothing to the datapoint store. The same goes for the
autopilot: when :3990 is unreachable or refuses a command, the UI shows the error.

Two Playwright tests run against the real bench (CI job `e2e-bench`):
`e2e/bench-instruments.spec.ts` checks that every Instruments tile shows a value under
`full-sensor`, and `e2e/bench-autopilot.spec.ts` engages and releases the sim autopilot (and checks
that a command without the token is refused). Locally they skip unless the bench is up;
`OMI_E2E_REQUIRE_BENCH=1` makes a missing bench fail instead.

## Rules

1. Workspaces depend only on `@omi/marine-data-contract`; never import another workspace by relative
   path. Services talk over Signal K / HTTP.
2. Shared constants and conversions live in the contract; do not re-declare them (knots→m/s, deg→rad).
3. One entry point per concern: sensors start through `scripts/sensor-launcher.mjs`, Pico 2 hardware
   through `scripts/pico2-control.mjs`, all tests through `npm test` (`scripts/run-tests.mjs`).
4. A workspace declares its test policy in `package.json`: `test:headless`, or `test:no-tests` plus a
   reason. Tests are not compiled into `dist`.
5. Config comes from `config/*.env` (see the `.example` files). An unsupported `AP_MOTOR_BACKEND`
   fails at startup instead of falling back.
6. Toolchain: Node ≥ 22, TypeScript/ESLint/Prettier from the repo root, `tsconfig.base.json` extended
   by each Node workspace, one `package-lock.json` at the root.

## marine-instrumentation-ui layers

```
src/app/
  core/         foundation: config, i18n, models, calculations, preferences, theme, infra services
  shared/       presentational components, directives, pipes, utils
  data-access/  HTTP/WebSocket clients (Signal K, chart engine, weather, vessel enrichment)
  state/        application stores built on data-access (datapoints, AIS, alarms, resources, …)
  features/     one folder per feature: pages, components, services, widgets
  layout/       app shell (top bar, banners) — the composition root
```

Allowed imports (enforced by `no-restricted-imports` in `.eslintrc.cjs`):

| From | May import |
|---|---|
| `core`, `shared` | each other only |
| `data-access`, `state` | `core`, `shared`, each other |
| `features` | everything except `layout`; other features only to compose their public components/services |
| `layout` | everything |

Angular conventions: standalone components, `inject()`, signals for new code. Existing decorator
`@Input/@Output` and `*ngIf` code is migrated opportunistically, not in bulk.

## UI styling

- Colours, glass surfaces and motion come from the `--gb-*` custom properties in
  `shared/styles/_glass-bridge-theme.scss`: one complete block per theme, `day`, `dusk` and `night`,
  each defining the same tokens. `PreferencesService` owns the theme (`data-theme` on the document);
  the top-bar toggle cycles day → dusk → night.
- `_tokens.scss` holds layout tokens (spacing, radius, z-index, shadows) and a few mixes derived
  from `--gb-*` (status tints, category gradients, glows). The legacy colour aliases are gone (M4e):
  components name `--gb-*` directly.
- `prefers-reduced-motion` stops animations and transitions globally (`_utilities.scss`).
- MapLibre paint properties and canvas drawing cannot read CSS variables directly; they are the only
  places colour values may be resolved in code.
- `npm run test:guardrails` freezes the remaining colour literals per file
  (`scripts/color-literals-baseline.json`): a file may lose literals, never gain them.

## marine-chart-engine layout

- `routes/` HTTP surface (`/charts`, `/catalog`, `/catalog/packages`, `/environment`, `/weather`,
  `/api/marine`, `/proxy/*`, `/bathymetry`, `/tides`); `services/` use cases and I/O;
  `marine-environment/{domain,application,infrastructure}` the marine-field providers (Open-Meteo wind
  and marine, Copernicus cache, HF radar); `download/`, `catalog/`, `cli/` supporting code.
- Dependency direction is `routes → services → marine-environment/domain`; `marine-environment` must
  not import `services/`.

## Operations

- Raspberry: code in `~/open-marine`, data under `/var/lib/open-marine`; units in `deploy/systemd`.
  The unit files currently hard-code the `manu` user and `/home/manu/open-marine`; adjust before
  installing on another account.
- Local state (`config/*.env`, `signalk-runtime/data`, chart caches, `*.local.json`) is git-ignored.

## Guardrails

| Check | Enforces | Command |
|---|---|---|
| ESLint `no-restricted-imports` | UI layer boundaries above | `npm run lint` |
| Colour ratchet | no new colour literals outside the token files | `npm run test:guardrails` |
| Documented commands | every `npm run …` / `node scripts/…` in README and `docs/` exists | `npm run test:guardrails` |
| i18n key parity | en/es dictionaries match and every key used in code exists | `npm run test:ui` |
| MC-32 inventory | SBOM matches the pinned lockfile | `npm run test:mc32` |

`npm run lint` runs the guardrails too, so CI enforces them.

## Known deviations (scheduled in [ROADMAP.md](ROADMAP.md))

- 424 colour literals left in 14 UI files (frozen by the ratchet), none in stylesheets since M4d. 81
  are the S-52 DAY/DUSK/NIGHT colour tables (`data-access/chart/s52-presentation.ts`, M5b), which
  MapLibre paint needs as values. The rest are MapLibre overlay paint and the static legend swatches
  (`features/chart/services/`, `chart-legend-data.ts`, `chart-vessel-types.ts`), plus three user-data
  defaults (waypoint/resource colour, vessel safety colour) that a colour input needs as hex.
  Canvas code (sparkline, oscilloscope, uPlot) reads `--gb-*` at draw time.
- Contrast: day and dusk text meets WCAG AA (4.5:1, 3:1 for large text). Night keeps muted text at
  ~4.2:1 on purpose, to protect dark adaptation. White text sits on `--gb-fill-accent`, not on
  `--gb-tick-reference`, which is tuned for lines.
- `e2e/chart-environment.spec.ts` › "map popover, weather widget and rapid style changes remain
  stable" fails on the current code: the waves layer never reaches the expected state. It predates
  M3 and stays out of CI until the weather work (M6) fixes it.

## Decisions

Architecture decision records live in [`docs/adr/`](adr/).
