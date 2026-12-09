# ADR-003: Weather is one field model fed by providers, GRIB included

- Status: Accepted; GRIB implemented in M6a
- Date: 2026-12-07

## Context

`marine-chart-engine/src/marine-environment/` already has a provider model (Open-Meteo wind and
marine, Copernicus IBI cache, Puertos HF radar) behind `ProviderRegistry` and `ModelSelector`. Its
bounds are fixed to the Ría de Vigo, there is no GRIB, and tides cover one station.

## Decision

- GRIB1/2 files become one more provider (`grib.provider.ts`), read with GDAL, which the chart
  toolchain already needs. Downloads are GFS/WW3 subsets by bounding box from NOMADS grib-filter.
- Bounds follow the chart view or the boat position instead of a fixed area.
- The UI has one timeline for every time-varying layer.
- Tides become multi-station (IHM España and NOAA CO-OPS), Vigo staying as the tested case.
- Weather routing (M7) consumes the same fields; it does not get its own data path.

## Consequences

- One sampling API serves map layers, the point forecast, weather along a route and routing.
- GDAL becomes required for GRIB import, as it already is for S-57 import; installation diagnostics
  must report it.
- Offline use depends on GRIB files downloaded before leaving coverage.
