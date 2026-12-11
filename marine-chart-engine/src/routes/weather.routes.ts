import { Router } from 'express';
import type { WeatherForecastService } from '../services/weather-forecast.service.js';
import { ATMOSPHERE_LAYERS, type AtmosphereLayerId, type WindFieldFeatureCollection, type WindFieldService } from '../marine-environment/infrastructure/wind-field.service.js';
import { sampleRegularGrid, type GribProvider } from '../marine-environment/infrastructure/grib.provider.js';
import type { MarineField } from '../marine-environment/domain/marine-field.js';
import { metersPerSecondToKnots } from '../marine-environment/domain/marine-math.js';
import { filterFeatureCollection, parseAreaPolygon } from '../services/geojson-area-filter.js';
import { parseChartIds, type MarineGeometryService } from '../services/marine-geometry.service.js';

export const createWeatherRouter = (
  weather: WeatherForecastService,
  windField: WindFieldService,
  marineGeometry: MarineGeometryService,
  grib?: GribProvider,
): Router => {
  const router = Router();

  router.get('/wind-field.geojson', async (req, res, next) => {
    try {
      const bbox = typeof req.query['bbox'] === 'string'
        ? req.query['bbox'].split(',').map(Number)
        : null;
      if (bbox && (bbox.length !== 4 || bbox.some((value) => !Number.isFinite(value)))) {
        res.status(400).json({ error: 'invalid_bbox', message: 'bbox must be west,south,east,north.' });
        return;
      }
      if (bbox) {
        const [west, south, east, north] = bbox as [number, number, number, number];
        if (
          west < -180 || east > 180 || south < -90 || north > 90
          || west >= east || south >= north || east - west > 12 || north - south > 12
        ) {
          res.status(400).json({
            error: 'invalid_bbox',
            message: 'bbox must be ordered, within world bounds and smaller than 12 degrees per axis.',
          });
          return;
        }
      }
      const time = typeof req.query['time'] === 'string' && Number.isFinite(Date.parse(req.query['time']))
        ? new Date(req.query['time']).toISOString()
        : new Date().toISOString();
      // An imported GRIB that covers the area and time wins; otherwise the live Open-Meteo field.
      const gribField = bbox && grib
        ? await grib.getField({ variable: 'wind', bbox: bbox as [number, number, number, number], time, source: 'grib', currentConditions: false })
          .catch(() => null)
        : null;
      const gribWind = gribField ? gribToWindFeatures(gribField, bbox as [number, number, number, number]) : null;
      const field = gribWind
        ? gribWind.field
        : await windField.getField(
          req.query['refresh'] === '1',
          bbox ? [bbox[0]!, bbox[1]!, bbox[2]!, bbox[3]!] : undefined,
        );
      const area = parseAreaPolygon(req.query['area']);
      const bounded = filterFeatureCollection(field, area);
      const effectiveBounds = field.properties.bounds;
      const mask = marineGeometry.marineMask(
        effectiveBounds,
        req.query['area'],
        parseChartIds(req.query['chartIds']),
      );
      res.type('application/geo+json').json(
        {
          ...bounded,
          // GRIB speed cells cover land too (wind exists there); arrows stay on water.
          features: [...(gribWind?.cells ?? []), ...marineGeometry.filterPointsToMask(bounded.features, mask)],
          properties: {
            ...bounded.properties,
            marineMask: mask.properties,
            sourceResolution: gribField
              ? Math.round((gribField.metadata.sourceResolution.approximateMeters ?? 0) / 1000)
              : bounded.properties.grid.approximateSpacingKm,
            renderSpacing: bounded.properties.grid.approximateSpacingKm,
            interpolation: gribWind ? 'bilinear-source-grid' : 'none',
          },
        },
      );
    } catch (error) {
      next(error);
    }
  });

  // Air temperature, rain, cloud and pressure "now", as one value cell per node of the wind grid.
  router.get('/atmosphere/:layer.geojson', async (req, res, next) => {
    try {
      const layer = req.params['layer'] as AtmosphereLayerId;
      const bbox = typeof req.query['bbox'] === 'string' ? req.query['bbox'].split(',').map(Number) : [];
      const [west, south, east, north] = bbox as [number, number, number, number];
      if (!Object.hasOwn(ATMOSPHERE_LAYERS, layer)) {
        res.status(404).json({ error: 'unknown_layer', message: 'Unknown atmospheric layer.' });
        return;
      }
      if (
        bbox.length !== 4 || bbox.some((value) => !Number.isFinite(value))
        || west < -180 || east > 180 || south < -90 || north > 90
        || west >= east || south >= north || east - west > 12 || north - south > 12
      ) {
        res.status(400).json({
          error: 'invalid_bbox',
          message: 'bbox must be west,south,east,north, ordered, within world bounds and smaller than 12 degrees per axis.',
        });
        return;
      }
      const field = await windField.getField(req.query['refresh'] === '1', [west, south, east, north]);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.type('application/geo+json').json(atmosphereCells(field, layer));
    } catch (error) {
      next(error);
    }
  });

  router.get('/forecast', async (req, res, next) => {
    const latitude = Number(req.query['latitude']);
    const longitude = Number(req.query['longitude']);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      res.status(400).json({ error: 'invalid_latitude', message: 'latitude must be between -90 and 90.' });
      return;
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      res.status(400).json({ error: 'invalid_longitude', message: 'longitude must be between -180 and 180.' });
      return;
    }

    try {
      res.json(await weather.getForecast(latitude, longitude, req.query['refresh'] === '1'));
    } catch (error) {
      next(error);
    }
  });

  return router;
};

const clampInt = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.ceil(value)));

/** One value cell per sampled node, each as wide as the grid spacing so the cells tile the area. */
export const atmosphereCells = (field: WindFieldFeatureCollection, layer: AtmosphereLayerId) => {
  const { bounds, grid, attribution, fetchedAt, state } = field.properties;
  const halfLon = (bounds[2] - bounds[0]) / Math.max(1, grid.columns - 1) / 2;
  const halfLat = (bounds[3] - bounds[1]) / Math.max(1, grid.rows - 1) / 2;
  return {
    type: 'FeatureCollection' as const,
    features: field.features.flatMap((node) => {
      const value = node.properties[layer];
      if (typeof value !== 'number') return [];
      const [longitude, latitude] = node.geometry.coordinates;
      const [w, s, e, n] = [longitude - halfLon, latitude - halfLat, longitude + halfLon, latitude + halfLat];
      return [{
        type: 'Feature' as const,
        geometry: { type: 'Polygon' as const, coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
        properties: {
          featureType: 'cell', layer, value, unit: ATMOSPHERE_LAYERS[layer].unit,
          provider: 'Open-Meteo', validTime: node.properties.validTime,
        },
      }];
    }),
    properties: { layer, unit: ATMOSPHERE_LAYERS[layer].unit, state, fetchedAt, attribution, bounds, grid },
  };
};

/**
 * GRIB wind resampled bilinearly onto a render grid over the view (16–40 nodes per axis, never coarser
 * than the source), so a ría still gets arrows from a 0.25° model. Also returns one speed cell per node
 * for the intensity background.
 */
export const gribToWindFeatures = (
  field: MarineField,
  bbox: [number, number, number, number],
): {
  field: WindFieldFeatureCollection;
  cells: Array<{
    type: 'Feature';
    geometry: { type: 'Polygon'; coordinates: number[][][] };
    properties: Omit<WindFieldFeatureCollection['features'][number]['properties'], 'featureType'> & { featureType: 'windCell' };
  }>;
} => {
  const grid = field.dataGrid;
  if (grid.kind !== 'regular') throw new Error('GRIB wind must be a regular grid');
  const { u, v, gust } = grid.components;
  if (!u || !v) throw new Error('GRIB wind field has no u/v components');
  const columns = clampInt((bbox[2] - bbox[0]) / grid.spacing[0], 16, 40);
  const rows = clampInt((bbox[3] - bbox[1]) / grid.spacing[1], 16, 40);
  const dx = (bbox[2] - bbox[0]) / columns;
  const dy = (bbox[3] - bbox[1]) / rows;
  // Only inside the GRIB: no extrapolation past its last node.
  const inside = (lon: number, lat: number) =>
    lon >= grid.origin[0] && lat >= grid.origin[1]
    && lon <= grid.origin[0] + (grid.width - 1) * grid.spacing[0]
    && lat <= grid.origin[1] + (grid.height - 1) * grid.spacing[1];
  const features: WindFieldFeatureCollection['features'] = [];
  const cells: ReturnType<typeof gribToWindFeatures>['cells'] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      const longitude = bbox[0] + (col + 0.5) * dx;
      const latitude = bbox[1] + (row + 0.5) * dy;
      if (!inside(longitude, latitude)) continue;
      // u/v are interpolated, then speed and direction derived, so directions never average wrongly.
      const uu = sampleRegularGrid(grid, u, longitude, latitude);
      const vv = sampleRegularGrid(grid, v, longitude, latitude);
      if (uu === null || vv === null) continue;
      const speedKnots = metersPerSecondToKnots(Math.hypot(uu, vv));
      const direction = ((Math.atan2(-uu, -vv) * 180 / Math.PI) % 360 + 360) % 360;
      const gustMps = gust ? sampleRegularGrid(grid, gust, longitude, latitude) : null;
      const properties = {
          speedKnots,
          gustKnots: gustMps === null ? null : metersPerSecondToKnots(gustMps),
          directionDeg: direction,
          flowDirectionDeg: (direction + 180) % 360,
          validTime: field.metadata.validTime,
          modelLatitude: null,
          modelLongitude: null,
          nearestSourceDistanceKm: 0,
          interpolation: 'bilinear-source-grid' as const,
      };
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [longitude, latitude] },
        properties: { ...properties, featureType: 'windDirection' },
      });
      const [w, s, e, n] = [longitude - dx / 2, latitude - dy / 2, longitude + dx / 2, latitude + dy / 2];
      cells.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
        properties: { ...properties, featureType: 'windCell' },
      });
    }
  }
  return {
    cells,
    field: {
      type: 'FeatureCollection',
      features,
      properties: {
        state: 'fresh',
        fetchedAt: field.metadata.retrievedAt,
        attribution: `${field.metadata.provider} · ${field.metadata.product}`,
        bounds: bbox,
        grid: {
          columns,
          rows,
          pointCount: features.length,
          approximateSpacingKm: Math.round(dy * 111.32),
        },
      },
    },
  };
};
