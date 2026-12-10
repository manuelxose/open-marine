# Raspberry Deployment

Open Marine is designed to run the main runtime on the Raspberry Pi. Phones, tablets, and laptops on the boat should only load the UI from the Raspberry in a browser. They should not run Signal K, sensors, autopilot, or the chart engine locally.

## Service Matrix

| Service | systemd unit | Port | Notes |
|---|---|---:|---|
| Signal K | `signalk` | 3000 | Docker Compose runtime in `signalk-runtime/` |
| UI | `omi-ui` | 4200 | Production build served by `scripts/serve-ui.mjs` (static, gzip, no compiler on the Pi) |
| GPS | `omi-gps` | n/a | Sensor publisher |
| IMU | `omi-imu` | n/a | Sensor publisher |
| Wind | `omi-wind` | n/a | Sensor publisher |
| AIS | `omi-ais` | UDP 10110 input | AIS publisher |
| Autopilot | `omi-autopilot` | 3990 | Command API |
| Chart engine | `omi-charts` | 8088 | Local chart catalog and tiles |

## Chart Storage

Use persistent storage outside the repository:

```bash
sudo mkdir -p /var/lib/open-marine/charts /var/lib/open-marine/chart-cache /var/lib/open-marine/chart-uploads
sudo chown -R manu:manu /var/lib/open-marine
```

For large MBTiles, raster charts, or bathymetry, mount a USB SSD at `/var/lib/open-marine` or bind-mount the specific chart directories there. SD cards are not recommended for large chart catalogs or heavy tile caches.

## Install Chart Engine Service

Build the package on the Raspberry after deployment:

```bash
cd /home/manu/open-marine
npm install
npm run build:charts
```

Install and start the service:

```bash
sudo cp deploy/systemd/omi-charts.service /etc/systemd/system/omi-charts.service
sudo cp deploy/polkit/49-omi-charts.rules /etc/polkit-1/rules.d/
sudo systemctl daemon-reload
sudo systemctl enable --now omi-charts
sudo systemctl status omi-charts
```

The polkit rule lets the UI service start `omi-charts` (and only start it) when someone picks a chart while the engine is stopped. Its `subject.user` must be the `User=` of `omi-ui.service`.

The service uses:

```txt
CHART_ENGINE_PORT=8088
CHART_ENGINE_DATA_DIR=/var/lib/open-marine
CHART_ENGINE_CACHE_DIR=/var/lib/open-marine/chart-cache
CHART_ENGINE_UPLOAD_DIR=/var/lib/open-marine/chart-uploads
CHART_ENGINE_REGISTRY_FILE=/var/lib/open-marine/charts/registry.local.json
CHART_ENGINE_UPLOAD_MAX_MB=2048
```

## UI Service

`npm run init` builds every workspace, the UI included (`marine-instrumentation-ui/dist/marine-instrumentation-ui/browser`). `omi-ui` serves that build with `node scripts/serve-ui.mjs` (`npm run start:ui:prod`): client routes get the app shell, hashed bundles are cached for a year, `index.html` is never cached, and text files go out gzipped. After pulling a new version, rebuild and restart:

```bash
npm run build:ui && sudo systemctl restart omi-ui
```

`npm run start:ui` (`ng serve`) is for development only: it compiles on every start and uses several times the memory.

## Offline at Sea

Everything the chart needs to draw comes from the Pi, so the UI works with no internet on board:

- Fonts are bundled in the build (Space Grotesk, JetBrains Mono, SIL OFL).
- Map label and sounding glyphs (Noto Sans) are served by the chart engine from `chart-cache/glyphs`; it fetches the Latin ranges at start whenever it is online.
- OpenStreetMap, OpenSeaMap and the WMS layers go through the chart engine's tile cache: an area seen online stays available. Past `CHART_ENGINE_TILE_CACHE_TTL_DAYS` (30 by default) a tile is refreshed when online and served stale when not; the storage quota prunes the disk.
- Imported ENC, MBTiles and raster charts, GRIB files, tide predictions and the bathymetry used by weather routing are local files.

Before leaving, open the chart over the passage area at the zoom levels you will use (or download a chart package) and refresh the GRIB and tides while online. Live sources (Open-Meteo, Copernicus, HF radar) need a connection; the UI shows their age.

## Browser Access

Open the UI from another device using the Raspberry host, for example:

```txt
http://<raspberry-host>:4200
```

The UI derives `APP_ENVIRONMENT.chartEngineApiUrl` from the same host and port `8088`, so a tablet uses `http://<raspberry-host>:8088`, not its own `localhost`. Styles that name `http://localhost:8088` (tiles, glyphs) are rebound to that host in MapLibre's `transformRequest`.

## Performance

Measured on the production build with Chrome throttling the CPU 4× and 6× (roughly a Raspberry Pi 4/5) and software WebGL, so frame rates are a floor: the chart canvas appears in 6.2 s / 9.9 s and pans at 15 / 12 fps. A CPU profile of the pan puts about 80 % of the time in rendering and about 3 % in application code (Angular change detection about 0.5 %), so the Pi's GPU, not the app, sets the frame rate. MapLibre already caps the pixel ratio at 1.5, disables fades and keeps a small tile cache; the wind particle layer stays under its 16.7 ms CPU budget in `e2e/chart-environment.spec.ts`. Use a 1080p display (pixel ratio 1) and a USB SSD for the chart cache.

## Diagnostics

```bash
npm run status
curl http://localhost:8088/health
curl http://localhost:8088/charts
journalctl -u omi-charts -f
```

If the chart engine is stopped, press **Start** in **Maps and layers**, or pick any chart: the UI starts it. If that fails, start the service by hand:

```bash
sudo systemctl start omi-charts
```

S-57 charts need no extra tools. GeoTIFF and KAP need GDAL: install it on the Raspberry, or convert them on a more powerful workstation and import the resulting MBTiles.

## Security

Do not store credentials in the repository. Keep `config/omi.env`, `config/raspberry.env`, Signal K secrets, and any local chart license material outside Git.
