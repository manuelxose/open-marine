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
| `marine-autopilot-engine` | Control loop, safety, motor backends (`sim`, `serial`, `hil`), command API; Pico 2 firmware in `pico2/` | `src/cli.ts` |
| `marine-chart-engine` | Chart registry/import, WMS/XYZ proxy + cache, MBTiles tiles, environment/weather/tides | `src/server.ts` |
| `marine-instrumentation-ui` | Angular UI | `src/main.ts` |
| `deploy/systemd` | Raspberry systemd units | — |
| `scripts/` | Cross-platform launchers (`sensor-launcher.mjs`, `pico2-control.mjs`, `run-tests.mjs`, …) | — |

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
