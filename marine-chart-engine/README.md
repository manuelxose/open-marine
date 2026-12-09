# Marine Chart Engine

Local/LAN chart service for loading legal nautical chart data into the Open Marine MapLibre UI.

It imports and serves MBTiles raster/vector charts, starts managed conversion jobs for legal local raster/S-57 files, exposes a dynamic catalog, and keeps encrypted/commercial chart formats out of scope. It does not use OpenCPN as a runtime dependency.

## Start

From the repository root:

```bash
npm run build:charts
npm run start:charts
```

The default service URL is `http://localhost:8088` in development. On Raspberry it runs as `omi-charts` on port `8088`.

Useful environment variables:

```txt
CHART_ENGINE_PORT=8088
CHART_ENGINE_DATA_DIR=/var/lib/open-marine
CHART_ENGINE_CACHE_DIR=/var/lib/open-marine/chart-cache
CHART_ENGINE_UPLOAD_DIR=/var/lib/open-marine/chart-uploads
CHART_ENGINE_REGISTRY_FILE=/var/lib/open-marine/charts/registry.local.json
CHART_ENGINE_UPLOAD_MAX_MB=2048
CHART_ENGINE_TILE_CACHE_TTL_DAYS=30
CHART_ENGINE_CACHE_MAX_MB=2048
CHART_ENGINE_CACHE_MIN_FREE_MB=2048
EMODNET_TILE_URL_TEMPLATE=
CHART_ENGINE_OWM_API_KEY=
CHART_ENGINE_COPERNICUS_SYNC_ENABLED=false
CHART_ENGINE_COPERNICUS_SYNC_HOURS=6
CHART_ENGINE_PYTHON=python3
```

On Windows development, paths default to `marine-chart-engine/data/`. On Linux/Raspberry, paths default to `/var/lib/open-marine`, so imported charts live in `/var/lib/open-marine/charts`. Use USB/SSD storage for large chart catalogs or bathymetry and mount or bind-mount it under `/var/lib/open-marine`.

## Raspberry Service

Install the service after building:

```bash
sudo mkdir -p /var/lib/open-marine/charts /var/lib/open-marine/chart-cache /var/lib/open-marine/chart-uploads
sudo chown -R manu:manu /var/lib/open-marine
sudo cp deploy/systemd/omi-charts.service /etc/systemd/system/omi-charts.service
sudo systemctl daemon-reload
sudo systemctl enable --now omi-charts
```

Diagnostics:

```bash
curl http://localhost:8088/health
curl http://localhost:8088/charts
journalctl -u omi-charts -f
```

## HTTP API

- `GET /health`
- `GET /charts`
- `GET /charts/:chartId/metadata`
- `POST /charts/import/mbtiles`
- `POST /charts/import/raster`
- `POST /charts/import/s57`
- `GET /charts/enc/updates` — imported S-57 cells against the NOAA catalogue (`current`, `update-available`, `new-edition`, `not-in-catalog`, `unknown`)
- `GET /charts/jobs/:jobId`
- `GET /grib` — imported GRIB files (grid, forecast times, variables, `expiresAt`)
- `POST /grib/import` — multipart `file` (GRIB1/2 with 10 m `UGRD`/`VGRD` and/or `HTSGW`)
- `POST /grib/download` — `{ model: 'gfs' | 'gfswave', bbox: [w,s,e,n], hours }` from NOAA NOMADS → 202 job
- `GET /grib/jobs/:id` — download progress and result
- `DELETE /grib/:id`
- `POST /api/marine/route-weather` — `{ points: [{ latitude, longitude, time }] }` (1–40) → wind, waves and currents sampled at each point at its own time (route ETAs); a variable without data says why
- `DELETE /charts/:chartId`
- `GET /charts/:chartId/raster/{z}/{x}/{y}.png`
- `GET /charts/:chartId/vector/{z}/{x}/{y}.pbf`
- `GET /bathymetry/emodnet/{z}/{x}/{y}.png`
- `GET /catalog/packages/ria-vigo`
- `GET /environment/catalog`
- `GET /environment/:layerId/times`
- `GET /environment/:layerId/:time.geojson`
- `GET /environment/:layerId/:time/:z/:x/:y.png`
- `GET /environment/sync/status`
- `POST /environment/sync`
- `GET /catalog/enc/marine-mask.geojson?bbox=west,south,east,north[&area=<Polygon>&chartIds=id,...]`
- `GET /catalog/enc/depth-overlay.geojson?bbox=west,south,east,north&safetyDepthM=5[&area=<Polygon>&layers=depth_areas,...]`
- `POST /catalog/enc/hazards/query`
- `POST /catalog/enc/route/check`
- `GET /catalog/ihm/feature-info?lng=&lat=&zoom=`
- `GET /tides/stations?bbox=w,s,e,n` — IHM (Spain) and NOAA CO-OPS tide stations in the box, nearest first (max 300); a source that fails is listed in `errors`
- `GET /tides/stations/:id?from=ISO&hours=24` — `ihm:<port>` or `noaa:<station>`: highs and lows (UTC) and a 10-minute height curve interpolated between them; Vigo falls back to MeteoGalicia. IHM times are UTC, not local
- `POST /routing/weather` — isochrone weather routing. Body `{ start: {latitude, longitude}, end, departure: ISO, polar: { twa[], tws[], speeds[tws][twa] }, useCurrents?, safetyDepthM? }` (start and end ≤ 10° apart, ≤ 72 h). Wind comes from imported GRIB only (422 without it), currents from the best current provider when they cover the time. Navigable water is, best first: indexed ENC inside its coverage (depth areas minus land, with every ENC danger for the safety depth — land, shallow areas, rocks, wrecks, obstructions — blocked with one cell of clearance), then the EMODnet DTM (~115 m, European seas, depths to LAT), then NOAA ETOPO 2022 (15″, global), keeping water at least `safetyDepthM` deep; the depth grid is fetched per area and cached in `chart-cache/bathymetry/` so a passage planned in harbour also routes offline. Without any of them it falls back to the 1:50M world coastline and says so. A start or destination in a berth is moved up to 1 NM to the nearest navigable cell (warning). Returns the full `track`, `waypoints` (line-of-sight simplified, legs stay in water), `isochrones` (cut where they would cross land), `summary`, `sources` and `warnings`; `reached: false` with the closest track when the forecast or the wind runs out. Advisory only: the depth models are not nautical charts

The marine mask prefers indexed geometry from authorised vector ENC imports (`DEPARE` minus
`LNDARE`), then the detailed bundled coastal mask, and finally Natural Earth’s global land
geometry. IHM public `GetFeatureInfo` remains informational and never feeds masks, depth safety or
alarms. The depth overlay returns `coverage: unavailable` when no authorised ENC index exists.

Hazard query and route check (advisory) read the same ENC index. The route check takes
`{ chartIds, waypoints: [{ latitude, longitude }], draftM, underKeelClearanceM, safetyDepthM, corridorWidthM }`
and answers per leg (`unsafe`, `minDepthM`, `truncated`, hazard features) for a corridor of that width
along the leg. A feature is a danger when it is land, a wreck/rock/obstruction not charted deeper than
the safety depth, or anything whose least depth (DRVAL1 for areas, VALSOU, VALDCO) is at or above
it; the safety depth is `max(safetyDepthM, draftM + underKeelClearanceM)`. More than 20 000 indexed
features in a corridor sets `truncated` instead of reporting safe water.

NOAA cells: `GET /catalog/sources/noaa-enc/charts?bbox=` lists the cells of the official
`ENCProdCat.xml` in a view, `POST /catalog/download/chart` downloads one and imports it as above
(`.000` plus updates), and the UI's chart manager (Offline charts) drives both. When the catalogue
cannot be fetched the list is the last fetched copy or empty, never placeholder collections.

Import endpoints accept multipart form data with a `file` field plus:

```txt
id=<lowercase-kebab-id>
label=<display name>
kind=raster|vector   # MBTiles only
```

Jobs are in-memory and report `queued`, `running`, `completed`, or `failed`. The imported chart catalog is persisted in `registry.local.json`, which is ignored by Git and should live under the configured persistent chart directory.

## Ria de Vigo preset

`GET /catalog/packages/ria-vigo` exposes the fixed bounds `[-9.05, 42.05, -8.40, 42.40]`, covering the inner ria, Cies, approaches and Baiona. IHM P2-P5 are selected automatically by zoom and remain online-only. EMODnet is marked offline-capable under its CC BY 4.0 product policy and can be captured with the resumable area-download endpoint or imported from an official DTM extract. OpenSeaMap remains online-only; import a legally obtained local seamark extract for its offline equivalent.

Imported local sources are added dynamically and returned by `GET /charts`. Bulk area caching is rejected for providers marked online-only; this includes IHM and the public OpenSeaMap tile service.

## MBTiles

MBTiles import copies a legal local `.mbtiles` file under `data/charts/` and registers it. Raster tile content type is detected from MBTiles metadata (`png`, `jpg`, `jpeg`, `webp`). Vector tiles are served as protobuf and `Content-Encoding: gzip` is sent only when the tile bytes are actually gzip-compressed.

CLI:

```bash
npm run charts:import-mbtiles -- --id galicia-raster --label "Galicia Raster" --kind raster --file C:\charts\galicia.mbtiles
npm run charts:import-mbtiles -- --id vigo-enc --label "Vigo ENC" --kind vector --file C:\charts\vigo.mbtiles
```

## Raster Conversion

GeoTIFF/KAP conversion requires GDAL on `PATH`:

```txt
gdal_translate
gdaladdo
```

The managed API and CLI convert to MBTiles with:

```txt
gdal_translate -of MBTILES -co TILE_FORMAT=PNG <input> <output.mbtiles>
gdaladdo -r average <output.mbtiles> 2 4 8 16
```

Dry run:

```bash
npm run charts:convert-raster -- --input C:\charts\source.tif --output C:\charts\source.mbtiles --dry-run
```

## S-57 Open ENC Conversion

Only unencrypted, legal S-57 `.000` files are supported. Conversion requires:

```txt
ogrinfo, ogr2ogr   (GDAL; ogrinfo lists the cell's classes so absent ones are skipped)
tippecanoe
```

Verified end to end with NOAA cell US5LGBCF (edition 2, updates .001–.005) using Debian trixie's
`gdal-bin` 3.10 and `tippecanoe` 2.53.

Layer mapping (`S57_LAYER_MAP` in `src/services/chart-import.service.ts` is the source):

```txt
DEPARE -> depth_areas            DEPCNT -> depth_contours         SOUNDG -> soundings
BOY* (LAT, CAR, SAW, SPP, ISD, INB) -> buoys
BCN* (LAT, CAR, ISD, SAW, SPP)  -> beacons
DAYMAR/TOPMAR -> daymarks        FOGSIG/RADSTA -> signals         LIGHTS -> lights
WRECKS/OBSTRN/UWTROC -> hazards  RESARE -> restricted_areas       DMPGRD -> special_areas
ACHARE -> anchorages             FAIRWY -> fairways               NAVLNE/RECTRC -> nav_lines
TSS* -> traffic_separation       CBLSUB/CBLOHD/PIPSOL -> cables_pipes
MORFAC -> moorings               BRIDGE/CAUSWY -> structures      SBDARE -> seabed
LNDARE -> land                   COALNE -> shoreline              M_COVR/M_QUAL -> coverage/data_quality
```

Every S-57 attribute is kept (lower-case); lists such as `colour` become `"3,1,3"` and single-valued
symbology attributes (`boyshp`, `catlam`, `scamin`, …) become numbers. Each feature also carries `cscl`,
the cell's compilation scale.

Updates: `.001`, `.002`, … next to the `.000` are applied in order (`-oo UPDATES=APPLY`); a gap in the
sequence stops the import. The cell's edition, update number, dates and compilation scale (DSID) are
written to `<chart>.mbtiles.enc-manifest.json` and drive `GET /charts/enc/updates`.

S-52 display (UI, [ADR-002](../docs/adr/ADR-002-s52-symbology-client-side.md)): the import also adds two rows
to the MBTiles `metadata` table, served with the chart list: `enc_compilation_scale` (quilting and
overzoom) and `enc_depth_contours`, the cell's VALDCO values (the safety contour is the shallowest of
them at or deeper than the mariner's safety depth). Cells imported earlier need a re-import for both.

Dry run:

```bash
npm run charts:convert-s57 -- --input C:\charts\US5EXAMPLE.000 --output C:\charts\example-enc.mbtiles --dry-run
```

## Bathymetry and environmental data

EMODnet WMS is available online. For a dependable offline Vigo package, download an official EMODnet DTM extract, convert it with `charts:convert-raster`, and import the resulting MBTiles. Store large rasters and caches on SSD-backed `CHART_ENGINE_DATA_DIR`.

Copernicus Marine IBI synchronization needs a free Copernicus Marine account and the Python dependencies in `scripts/requirements-copernicus.txt`. Authenticate with the standard `copernicusmarine login` flow, then run `npm run charts:sync-copernicus`. Setting `CHART_ENGINE_COPERNICUS_SYNC_ENABLED=true` refreshes the five-day cache with exponential backoff; the last valid forecast remains available offline. OpenWeather atmospheric tiles are optional and need `CHART_ENGINE_OWM_API_KEY`. IHM Vigo port 29 predictions are cached automatically.

### GRIB forecasts

GRIB files are read with GDAL (`gdalinfo`, `gdal_translate`; the same install as raster import) and
stored under `$CHART_ENGINE_DATA_DIR/grib` as the original file plus a float32 grid. The `grib` marine
provider serves 10 m wind and GFS-Wave fields, interpolating linearly between forecast frames. An
imported GRIB that covers the view and time is preferred over automatic sources for wind and waves.
The chart wind layer (`/weather/wind-field.geojson?time=`) resamples it bilinearly onto a 16–40 node
grid over the view (so a ría gets arrows from a 0.25° model) plus speed cells for the background, and
falls back to Open-Meteo. Imported times are added to the wind and wave timelines.

`POST /grib/download` answers 202 with a job; `GET /grib/jobs/:id` reports `downloading` with steps
done/total, then `converting`, then the imported GRIB or the error.

Downloads use NOMADS grib-filter (GFS 0.25° and GFS-Wave 0.25°, every 3 h, up to 120 h, areas up to
30° per axis) and need internet; the files then work offline until their last forecast time.

## UI Integration

The Angular UI reads `APP_ENVIRONMENT.chartEngineApiUrl`, loads the engine catalog from `GET /charts`, and merges engine sources with the built-in OSM, Nautical, and ENC demo sources. Runtime navigation stays on `/chart`; chart source management, import, jobs, and diagnostics live on the independent `/charts` page.

When the UI is opened from another device, the chart engine URL is built from the same host and port `8088`, so the browser calls `http://<raspberry-host>:8088` instead of its own `localhost`.

If the chart engine is offline, already imported MBTiles continue to work. Remote IHM, EMODnet and atmospheric layers report an explicit unavailable or stale state.

## Explicitly Out Of Scope

S-63, oeSENC, encrypted charts, commercial chart decryption, and licensing bypasses are not supported. Those formats require legal permits, licensed datasets, and compliant vendor/decryption flows outside this service.

This software is for recreational situational awareness. It is not an ECDIS and does not replace current official charts or Notices to Mariners. Tide predictions are predictions, not observed water levels; the UI does not apply them to soundings unless the source datum is known and compatible.
