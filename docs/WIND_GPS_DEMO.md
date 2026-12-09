# Test bench and wind/GPS demo

## Local bench

Start Signal K (Docker), the sim autopilot, the simulation bench and the Angular UI, and wait until
each one answers:

```powershell
npm run bench
```

Then pick a scenario in Diagnostics. To start one directly:

```powershell
npm run bench -- --scenario full-sensor
```

| Scenario | Mode | What it is for |
|---|---|---|
| `full-sensor` | data | Publishes every path the instrument catalogue uses: every Instruments tile shows a value |
| `motor-cruise` | data | Engine, fuel, alternator, battery and depth while motoring |
| `low-battery` | data | House voltage falls through the low and critical alarm bands |
| `env-speed`, `env-wind`, `env-current`, `env-wind-shift` | closed-loop | Environment for the sim autopilot: engage it from the Autopilot page |

Data scenarios run without the autopilot: the sim autopilot publishes its own simulated boat, so the
launcher does not start it for them. Closed-loop scenarios need it and the same `AP_API_TOKEN`; the
launcher uses `AP_API_TOKEN` from `config/omi.env`, or keeps a bench token in `.omi-bench-token`,
and prints it so you can paste it in Settings → Connections.

Open:

- UI: `http://localhost:4200/`
- Signal K: `http://localhost:3000/signalk`
- Signal K vessel API: `http://localhost:3000/signalk/v1/api/vessels/self`

On the chart, enable the wind control. The chart settings allow selecting true or apparent wind.

The launcher writes `.omi-bench-*.log` and `.omi-bench-*.pid` in the repository root.
`npm run bench:stop` stops what it started; Signal K keeps running (`npm run stop:signalk`). Do not
run the real wind publisher and a bench scenario at the same time: both publish `environment.wind.*`.
## Raspberry NMEA 0183 wind sensor

Supported sentences:

- `MWV` apparent (`R`) and true-relative (`T`) wind.
- `MWD` true-ground direction and speed.
- Speed units `N` (knots), `K` (km/h), and `M` (m/s).

Configure `config/omi.env`:

```dotenv
WIND_DEVICE=/dev/ttyUSB0
WIND_BAUD=4800
WIND_HOST=127.0.0.1
WIND_PORT=3000
WIND_NO_PUBLISH=false
```

Install the serial and Signal K WebSocket dependencies:

```bash
bash marine-sensor-gateway/rpi/wind/setup_wind.sh
```

Validate without publishing:

```bash
WIND_NO_PUBLISH=true bash scripts/start-wind.sh
```

Run normally:

```bash
bash scripts/start-wind.sh
```

Install the prepared service after adjusting `User`, `WorkingDirectory`, and
`ExecStart` if the repository is not in `/home/manu/open-marine`:

```bash
sudo cp deploy/systemd/omi-wind.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now omi-wind.service
systemctl status omi-wind.service
journalctl -u omi-wind.service -f
```

The UI derives true wind when the sensor only provides apparent wind, using live
heading/COG and GPS speed. Wind visualization is hidden after five seconds
without a complete fresh sample.
