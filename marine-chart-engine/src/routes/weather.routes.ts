import { Router } from 'express';
import type { WeatherForecastService } from '../services/weather-forecast.service.js';
import type { WindFieldFeatureCollection, WindFieldService } from '../marine-environment/infrastructure/wind-field.service.js';
import type { GribProvider } from '../marine-environment/infrastructure/grib.provider.js';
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
      const field = gribField
        ? gribToWindFeatures(gribField, bbox as [number, number, number, number])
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
          features: marineGeometry.filterPointsToMask(bounded.features, mask),
          properties: {
            ...bounded.properties,
            marineMask: mask.properties,
            sourceResolution: bounded.properties.grid.approximateSpacingKm,
            renderSpacing: bounded.properties.grid.approximateSpacingKm,
            interpolation: 'none',
          },
        },
      );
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

/** GRIB wind nodes inside the view, in the shape the chart's wind layer already draws. */
export const gribToWindFeatures = (
  field: MarineField,
  bbox: [number, number, number, number],
): WindFieldFeatureCollection => {
  const grid = field.dataGrid;
  if (grid.kind !== 'regular') throw new Error('GRIB wind must be a regular grid');
  const { speed, directionFrom, gust } = grid.components;
  const features: WindFieldFeatureCollection['features'] = [];
  for (let index = 0; index < grid.nodeCount; index += 1) {
    const longitude = grid.origin[0] + (index % grid.width) * grid.spacing[0];
    const latitude = grid.origin[1] + Math.floor(index / grid.width) * grid.spacing[1];
    const speedMps = speed?.[index] ?? null;
    const direction = directionFrom?.[index] ?? null;
    if (speedMps === null || direction === null) continue;
    if (longitude < bbox[0] || longitude > bbox[2] || latitude < bbox[1] || latitude > bbox[3]) continue;
    const gustMps = gust?.[index] ?? null;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties: {
        featureType: 'windDirection',
        speedKnots: metersPerSecondToKnots(speedMps),
        gustKnots: gustMps === null ? null : metersPerSecondToKnots(gustMps),
        directionDeg: direction,
        flowDirectionDeg: (direction + 180) % 360,
        validTime: field.metadata.validTime,
        modelLatitude: latitude,
        modelLongitude: longitude,
        nearestSourceDistanceKm: 0,
        interpolation: 'none',
      },
    });
  }
  const columns = new Set(features.map((feature) => feature.geometry.coordinates[0])).size;
  return {
    type: 'FeatureCollection',
    features,
    properties: {
      state: 'fresh',
      fetchedAt: field.metadata.retrievedAt,
      attribution: `${field.metadata.provider} · ${field.metadata.product}`,
      bounds: bbox,
      grid: {
        columns,
        rows: columns ? Math.round(features.length / columns) : 0,
        pointCount: features.length,
        approximateSpacingKm: Math.round((field.metadata.sourceResolution.approximateMeters ?? 0) / 1000),
      },
    },
  };
};
