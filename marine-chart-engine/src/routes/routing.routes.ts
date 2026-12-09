import { Router } from 'express';
import type { MultiPolygon } from 'polygon-clipping';
import type { MarineEnvironmentEngine } from '../marine-environment/application/marine-environment-engine.js';
import type { BoundingBox, MarineField } from '../marine-environment/domain/marine-field.js';
import { metersPerSecondToKnots } from '../marine-environment/domain/marine-math.js';
import type { MarineGeometryService } from '../services/marine-geometry.service.js';
import { distanceNm, routeIsochrones, simplifyTrack, validatePolar, type Polar, type RoutePoint, type StepConditions } from '../routing/isochrone-router.js';
import { rasterizeWater } from '../routing/water-grid.js';

const MAX_HOURS = 72;
const MAX_SPAN_DEG = 10;
/** A field more than this far from the step time is not used (GRIB ended, or a provider that only has "now"). */
const MAX_TIME_GAP_MS = 3 * 3_600_000;

interface WeatherRouteBody {
  start: { lat: number; lon: number };
  end: { lat: number; lon: number };
  departureMs: number;
  polar: Polar;
  useCurrents: boolean;
}

export const parseWeatherRouteBody = (body: unknown): WeatherRouteBody | string => {
  const value = (body ?? {}) as Record<string, unknown>;
  const point = (raw: unknown) => {
    const { latitude, longitude } = (raw ?? {}) as Record<string, unknown>;
    const lat = Number(latitude);
    const lon = Number(longitude);
    return Number.isFinite(lat) && Math.abs(lat) <= 80 && Number.isFinite(lon) && Math.abs(lon) <= 180 ? { lat, lon } : null;
  };
  const start = point(value['start']);
  const end = point(value['end']);
  if (!start || !end) return 'start and end must be { latitude, longitude } (|latitude| ≤ 80)';
  if (Math.abs(start.lat - end.lat) > MAX_SPAN_DEG || Math.abs(start.lon - end.lon) > MAX_SPAN_DEG) return `start and end must be within ${MAX_SPAN_DEG}° of each other`;
  if (distanceNm(start, end) < 0.1) return 'start and end are the same place';
  const departureMs = typeof value['departure'] === 'string' ? Date.parse(value['departure']) : Number.NaN;
  if (!Number.isFinite(departureMs)) return 'departure must be an ISO time';
  const polar = validatePolar(value['polar']);
  if (!polar) return 'polar must be { twa: number[], tws: number[], speeds: number[tws][twa] } with ascending angles and speeds';
  return { start, end, departureMs, polar, useCurrents: value['useCurrents'] !== false };
};

const inside = (field: MarineField, lat: number, lon: number): boolean => {
  const [west, south, east, north] = field.metadata.boundingBox;
  return lon >= west && lon <= east && lat >= south && lat <= north;
};

const timeGap = (field: MarineField, ms: number): number => Math.abs(Date.parse(field.metadata.validTime) - ms);

/** Front points are joined by bearing from the start; neighbours can sit on both sides of a headland, so cut there. */
export const splitOverLand = (
  points: Array<[number, number]>,
  segmentIsWater: (a: [number, number], b: [number, number]) => boolean,
): Array<Array<[number, number]>> => {
  const lines: Array<Array<[number, number]>> = [];
  let line: Array<[number, number]> = [];
  for (const point of points) {
    if (line.length > 0 && !segmentIsWater(line[line.length - 1]!, point)) {
      if (line.length > 1) lines.push(line);
      line = [];
    }
    line.push(point);
  }
  if (line.length > 1) lines.push(line);
  return lines;
};

export const createRoutingRouter = (engine: MarineEnvironmentEngine, marineGeometry: MarineGeometryService): Router => {
  const router = Router();

  router.post('/weather', async (req, res, next) => {
    const parsed = parseWeatherRouteBody(req.body);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: 'INVALID_ROUTING_REQUEST', message: parsed });
      return;
    }
    const { start, end, departureMs, polar, useCurrents } = parsed;
    try {
      const span = Math.max(Math.abs(start.lat - end.lat), Math.abs(start.lon - end.lon));
      const pad = Math.min(1, Math.max(0.25, span * 0.3));
      const bbox: BoundingBox = [
        Math.max(-180, Math.min(start.lon, end.lon) - pad),
        Math.max(-85, Math.min(start.lat, end.lat) - pad),
        Math.min(180, Math.max(start.lon, end.lon) + pad),
        Math.min(85, Math.max(start.lat, end.lat) + pad),
      ];
      const mask = marineGeometry.marineMask(bbox, null, []);
      const water = (mask.features[0]?.geometry.coordinates ?? []) as MultiPolygon;
      const grid = rasterizeWater(water, bbox, Math.max(0.002, (bbox[2] - bbox[0]) / 600));
      for (const [name, p] of [['start', start], ['end', end]] as const) {
        if (!grid.isWater(p.lon, p.lat)) {
          res.status(422).json({ error: 'ROUTING_POINT_ON_LAND', message: `The ${name} is on land in the ${mask.properties.precision} coastline; move it onto open water` });
          return;
        }
      }

      const warnings = new Set<string>();
      const sources = { wind: null as string | null, currents: null as string | null, coastline: mask.properties.source };
      if (mask.properties.source === 'global-fallback') {
        warnings.add('Coastline is the coarse world fallback (1:50M): the route can cross headlands and small islands. Load ENC charts for the area (or run npm run sync:coastal-mask) before using it');
      }
      let windEndsAt: number | null = null;
      const conditionsAt = async (ms: number): Promise<StepConditions> => {
        const time = new Date(ms).toISOString();
        // Only an imported GRIB has wind that changes over the passage; other wind sources here are "now" only.
        const wind = await engine.getField({ variable: 'wind', bbox, time, source: 'grib', currentConditions: false })
          .then((response) => response.field)
          .catch(() => null);
        if (wind && sources.wind === null) sources.wind = wind.metadata.model;
        const windOk = wind !== null && timeGap(wind, ms) <= MAX_TIME_GAP_MS;
        if (!windOk && windEndsAt === null) windEndsAt = ms;
        let current: MarineField | null = null;
        if (useCurrents) {
          current = await engine.getField({ variable: 'currents', bbox, time, source: 'auto', currentConditions: false })
            .then((response) => response.field)
            .catch(() => null);
          if (current && timeGap(current, ms) > MAX_TIME_GAP_MS) {
            warnings.add('Currents are left out where no current forecast covers the passage time');
            current = null;
          }
          if (current && sources.currents === null) sources.currents = current.metadata.model;
        }
        return {
          wind: (lat, lon) => {
            if (!windOk || !inside(wind!, lat, lon)) return null;
            const { speed, directionFrom } = engine.sample(wind!, lat, lon).value;
            return speed == null || directionFrom == null ? null : { speedKn: metersPerSecondToKnots(speed), fromDeg: directionFrom };
          },
          current: (lat, lon) => {
            if (!current || !inside(current, lat, lon)) return null;
            const { u, v } = engine.sample(current, lat, lon).value;
            return u == null || v == null ? null : { eastKn: metersPerSecondToKnots(u), northKn: metersPerSecondToKnots(v) };
          },
        };
      };

      // Steps of 10–60 min, about 30 over a passage at 5 kn.
      const stepMinutes = Math.min(60, Math.max(10, Math.round((distanceNm(start, end) / 5 / 30) * 12) * 5));
      const result = await routeIsochrones({
        start, end, departureMs, polar,
        stepMs: stepMinutes * 60_000,
        maxSteps: Math.ceil((MAX_HOURS * 60) / stepMinutes),
        headingStepDeg: 5,
        conditionsAt,
        segmentIsWater: grid.segmentIsWater,
      });
      if (sources.wind === null) {
        res.status(422).json({
          error: 'ROUTING_NO_WIND_FORECAST',
          message: 'No imported GRIB wind covers this passage; download GFS wind for the area in Weather & sea first',
        });
        return;
      }
      if (!result.reached && windEndsAt !== null) {
        warnings.add(`The wind forecast ends at ${new Date(windEndsAt).toISOString()}, before the destination was reached`);
      }
      const point = (p: RoutePoint) => ({
        latitude: Number(p.lat.toFixed(5)),
        longitude: Number(p.lon.toFixed(5)),
        time: new Date(p.timeMs).toISOString(),
        headingDeg: p.headingDeg === null ? null : Math.round(p.headingDeg),
        twsKn: p.twsKn === null ? null : Number(p.twsKn.toFixed(1)),
        twaDeg: p.twaDeg === null ? null : Math.round(p.twaDeg),
        boatSpeedKn: p.boatSpeedKn === null ? null : Number(p.boatSpeedKn.toFixed(1)),
        sogKn: p.sogKn === null ? null : Number(p.sogKn.toFixed(1)),
      });
      const last = result.track[result.track.length - 1]!;
      res.json({
        reached: result.reached,
        track: result.track.map(point),
        waypoints: simplifyTrack(result.track).map(point),
        isochrones: result.isochrones.map((iso) => ({
          time: new Date(iso.timeMs).toISOString(),
          lines: splitOverLand(iso.coordinates, grid.segmentIsWater)
            .map((line) => line.map(([lon, lat]) => [Number(lon.toFixed(4)), Number(lat.toFixed(4))])),
        })),
        summary: {
          departure: new Date(departureMs).toISOString(),
          arrival: result.reached ? new Date(last.timeMs).toISOString() : null,
          durationHours: Number(((last.timeMs - departureMs) / 3_600_000).toFixed(2)),
          distanceNm: Number(result.track.slice(1).reduce((sum, p, i) => sum + distanceNm(result.track[i]!, p), 0).toFixed(1)),
          stepMinutes,
        },
        sources,
        warnings: [...warnings],
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
};
