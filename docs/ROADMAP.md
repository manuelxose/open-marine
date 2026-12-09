# Roadmap

Milestone by milestone, one reviewable PR each (large milestones in sub-PRs). The app keeps working
after every milestone.

Statuses: `PASS` (done and verified), `PARTIAL` (done with recorded gaps), `BLOCKED` (waiting on
something external: a licence, an account, hardware), `FAIL`, `IN PROGRESS`, `PLANNED`.

| Milestone | Scope | Status | PR |
|---|---|---|---|
| M0 Baseline | Instruments fixed (SI conversion, catalogue without sourceless entries, one tile renderer), glass tokens, theme owned by `PreferencesService`, i18n parity test | PASS | manuelxose/open-marine#15 |
| M1 One repository | MC-32 merged into main, token-authenticated autopilot commands ([ADR-001](adr/ADR-001-autopilot-command-auth.md)), MC-32 inventory in CI; Embarcarte points at `../open-marine` | PASS | manuelxose/open-marine#16, manuelxose/embarcarte#35 |
| M2 Architecture | [ARCHITECTURE.md](ARCHITECTURE.md), this roadmap, ADR-001…004, colour-literal ratchet, documented-command check | PASS | manuelxose/open-marine#17 |
| M3 Test bench | M3a: `npm run bench` launcher, real presets including `full-sensor` (every catalogue path), scenario-default run mode, `--scenario`; M3b: diagnostics and autopilot without local fakes, e2e against the bench ("every instrument shows a value", autopilot engage/standby) in CI | M3a PASS; M3b PASS (the e2e job runs on every push to `main` and is green) | M3a: manuelxose/open-marine#18; M3b: #19 |
| M4 Glass design | M4a token system and primitives, `day/dusk/night`; M4b shell, dashboard, instruments; M4c chart overlays; M4d other pages; M4e de-duplication and dead code | M4a–M4e PASS | M4a: manuelxose/open-marine#20; M4b: #21; M4c: #22; M4d: #23; M4e: #24 |
| M5 Professional charts | M5a S-57 ingestion with updates; M5b S-52 symbology, safety contour, SCAMIN, quilting ([ADR-002](adr/ADR-002-s52-symbology-client-side.md)); M5c route editing and safety check | M5a PASS (real NOAA cell US5LGBCF imported with GDAL 3.10 + tippecanoe 2.53 in Docker: 5 updates applied, 22 tile layers, `/charts/enc/updates` = current); M5b PASS (S-52 day/dusk/night palettes on the theme, safety/shallow/deep contours, SCAMIN, quilting of two real NOAA cells, overzoom badge, legend from the style; checked in the browser); M5c PASS (drag waypoints / leg midpoints to edit the route, route order kept across reloads, per-leg ENC check shown on the chart and in the route panel, NOAA cells in view listed, downloaded and updated from the UI, GeoTIFF import shown on the chart; real NOAA cell US5CA1MS downloaded and converted from the UI) | M5a: #25; M5b: #26; M5c: #27 |
| M6 Weather and tides | M6a GRIB; M6b dynamic coverage and one timeline; M6c multi-station tides ([ADR-003](adr/ADR-003-weather-fields-and-grib.md)) | M6a PASS (GFS 0.25° wind and GFS-Wave from NOMADS for the weather area, GRIB file import, GRIB manager with expiry and download/upload progress in Weather & sea; imported GRIB preferred for wind and waves, resampled for rías, wind speed background from the GRIB; real 12Z run downloaded through GDAL 3.10 in Docker, direction checked against Open-Meteo); M6b PASS (weather area follows the chart view, clamped to 12°, saved zones still selectable; one forecast timeline over the chart for every active layer; quick forecast for a tapped chart point with waves, current and model; route legs with ETAs from SOG or a planned speed/departure and wind/waves at each leg's midpoint and time, checked against the imported GFS GRIB); M6c PASS (IHM and NOAA CO-OPS stations on the chart, select by click, today's curve, current height and trend in Weather & sea; all times UTC from the engine, which fixes Vigo's IHM times that were shown as local; checked live against IHM, MeteoGalicia and NOAA) | M6a: [#28](https://github.com/manuelxose/open-marine/pull/28); M6b: [#29](https://github.com/manuelxose/open-marine/pull/29); M6c: [#30](https://github.com/manuelxose/open-marine/pull/30) |
| M7 Weather routing | Polars, isochrone router in the chart engine, planner UI | PASS (polar import from CSV/.pol in Settings → Vessel, shared with Performance; isochrone router `POST /routing/weather` with imported GRIB wind, currents and the marine mask, deterministic tests with synthetic wind and a fixed polar (beam reach, tacking, island, breakwater, current, calm); "Optimise with weather" in the route panel draws isochrones and the optimal track and can replace the route's middle waypoints in Signal K, which the M5c ENC check then reviews leg by leg; checked live Cíes ↔ Vigo on the 12Z GFS run). M7b PASS: land and depth from ENC (with every ENC danger for the safety depth as an obstacle), else the EMODnet DTM, else NOAA ETOPO 2022, fetched per area and cached for offline use; safety depth from the chart settings and the draft; a start or destination in a berth snaps to navigable water; line-of-sight waypoints. Checked live on EMODnet in the Ría de Vigo and on two real NOAA ENC cells (Long Beach) against the ENC route check | M7: [#31](https://github.com/manuelxose/open-marine/pull/31); M7b: [#32](https://github.com/manuelxose/open-marine/pull/32) |
| M8 Hardening | Raspberry Pi performance, offline mode, full e2e in CI, deployment, final docs | PARTIAL: production UI served by `scripts/serve-ui.mjs` (`omi-ui` no longer runs `ng serve`); offline fonts, glyphs and base map (stale tiles served when the remote is unreachable); labels on every base map; chart, weather and tide e2e in CI. BLOCKED: performance measured with 4×/6× CPU throttling, not on a real Raspberry Pi (no hardware here) — see `docs/RASPBERRY_DEPLOYMENT.md` | [#33](https://github.com/manuelxose/open-marine/pull/33), manuelxose/embarcarte#36 |
| M9 Chart and instruments redesign | Navigation data bar (SOG/COG/HDG/DPT/AWS/POS, route data) replacing the duplicated quick-instruments panel; chart tools and view controls as two 48 px rails; list panel closed by default; vessel labels kept apart; one frame per instrument tile; speedometer and compass needle fixes | PARTIAL: build, lint, guardrails, unit tests and the mobile-layout and offline-assistant e2e pass; checked in the browser against the `full-sensor` bench (night, day, phone). The wind-particle CPU gate in `chart-environment` e2e passed once and then failed under external CPU load (85 %, a game running); rerun on an idle machine or in CI | — |

All milestones are merged into `main` (CI green at the M8 merge). What is left is outside the code:
the Raspberry Pi measurement (M8) and the limits below.

## Recorded limits

- Physical actuation is blocked by the MC-32 gate (`requireSimulatedMotor`) until an independent
  safety verification. HIL, production and serial motor modes stop at startup. `BLOCKED` on that
  verification, not on code.
- IHM S-63 encrypted charts need a licence and are out of scope until one exists (`BLOCKED`).
- Copernicus sync needs the user's own account credentials (`BLOCKED` without them).
- The S-52 work is a subset for situational awareness, not a type-approved ECDIS.

## Verification per milestone

1. `npm run build`, `npm run lint` (includes the guardrails), `npm test`, `npm run test:mc32`.
2. The real stack in the browser on the pages touched: day and night (dusk from M4a), desktop and
   mobile.
3. e2e for the areas touched (in CI from M3).
4. This table updated in the same PR.
