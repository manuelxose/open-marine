import { Router } from 'express';
import type { MultiPolygon } from 'polygon-clipping';
import type { MarineEnvironmentEngine } from '../marine-environment/application/marine-environment-engine.js';
import type { BoundingBox, MarineField } from '../marine-environment/domain/marine-field.js';
import { metersPerSecondToKnots } from '../marine-environment/domain/marine-math.js';
import type { MarineGeometryService } from '../services/marine-geometry.service.js';
import { distanceNm, routeIsochrones, simplifyTrack, validatePolar, type Polar, type RoutePoint, type StepConditions } from '../routing/isochrone-router.js';
import type { EncHazardService } from '../services/enc-hazard.service.js';
import type { BathymetryService } from '../routing/bathymetry.js';
import { buildRoutingGrid } from '../routing/routing-grid.js';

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
  /** Water shallower than this (metres below chart datum) is avoided. */
  safetyDepthM: number;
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
  const safetyDepthM = value['safetyDepthM'] === undefined ? 0 : Number(value['safetyDepthM']);
  if (!Number.isFinite(safetyDepthM) || safetyDepthM < 0 || safetyDepthM > 50) return 'safetyDepthM must be 0–50 m';
  return { start, end, departureMs, polar, useCurrents: value['useCurrents'] !== false, safetyDepthM };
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

/** How far a start or destination in a berth may be moved to the nearest navigable cell. */
const MAX_SNAP_NM = 1;

export const createRoutingRouter = (
  engine: MarineEnvironmentEngine,
  marineGeometry: MarineGeometryService,
  encHazards: EncHazardService,
  bathymetry: BathymetryService,
): Router => {
  const router = Router();

  router.post('/weather', async (req, res, next) => {
    const parsed = parseWeatherRouteBody(req.body);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: 'INVALID_ROUTING_REQUEST', message: parsed });
      return;
    }
    const { departureMs, polar, useCurrents, safetyDepthM } = parsed;
    const requested = { start: parsed.start, end: parsed.end };
    try {
      const { start: a, end: b } = requested;
      const span = Math.max(Math.abs(a.lat - b.lat), Math.abs(a.lon - b.lon));
      const pad = Math.min(1, Math.max(0.25, span * 0.3));
      const bbox: BoundingBox = [
        Math.max(-180, Math.min(a.lon, b.lon) - pad),
        Math.max(-85, Math.min(a.lat, b.lat) - pad),
        Math.min(180, Math.max(a.lon, b.lon) + pad),
        Math.min(85, Math.max(a.lat, b.lat) + pad),
      ];
      const warnings = new Set<string>();
      const enc = marineGeometry.encWater(bbox);
      const hazards = enc ? encHazards.areaHazards(bbox, safetyDepthM) : { hazards: [], truncated: false };
      if (hazards.truncated) warnings.add('Too many ENC features in this area: some dangers may be missing from the route check');
      const routingGrid = buildRoutingGrid({
        bbox, safetyDepthM, enc, hazards: hazards.hazards,
        bathymetry: await bathymetry.grid(bbox),
        fallbackWater: () => (marineGeometry.marineMask(bbox, null, []).features[0]?.geometry.coordinates ?? []) as MultiPolygon,
      });
      const { grid } = routingGrid;
      if (routingGrid.coarse) {
        warnings.add('No depth model or ENC could be loaded (offline?): the coastline is the coarse world fallback (1:50M) and the route can cross headlands and small islands');
      }

      // A berth or a quay is not navigable in a ~100 m model: start or end at the nearest navigable cell.
      const snap = (name: 'start' | 'end', p: { lat: number; lon: number }) => {
        if (grid.isWater(p.lon, p.lat)) return p;
        const near = grid.nearestWater(p.lon, p.lat, MAX_SNAP_NM / 60 / Math.cos((p.lat * Math.PI) / 180));
        const moved = near && { lon: near[0], lat: near[1] };
        if (!moved || distanceNm(p, moved) > MAX_SNAP_NM) return null;
        warnings.add(`The ${name} is not navigable at ${safetyDepthM} m in the ${routingGrid.sources.join(' + ')} model; the route ${name === 'start' ? 'starts' : 'ends'} ${Math.round(distanceNm(p, moved) * 1852)} m away and that leg is not checked`);
        return moved;
      };
      const start = snap('start', a);
      const end = snap('end', b);
      if (!start || !end) {
        res.status(422).json({
          error: 'ROUTING_POINT_ON_LAND',
          message: `The ${start ? 'destination' : 'start'} is more than ${MAX_SNAP_NM} NM from water deeper than ${safetyDepthM} m in the ${routingGrid.sources.join(' + ')} model; move it onto open water`,
        });
        return;
      }
      const sources = { wind: null as string | null, currents: null as string | null, coastline: routingGrid.sources.join(' + ') };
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
      // Put back the requested start/end if they were moved to navigable water.
      const withEnds = (track: RoutePoint[]): RoutePoint[] => {
        const out = [...track];
        if (start !== a) out.unshift({ ...out[0]!, ...a, headingDeg: null, twsKn: null, twaDeg: null, boatSpeedKn: null, sogKn: null });
        if (result.reached && end !== b) out.push({ ...out[out.length - 1]!, ...b });
        return out;
      };
      const track = withEnds(result.track);
      const last = track[track.length - 1]!;
      res.json({
        reached: result.reached,
        track: track.map(point),
        waypoints: withEnds(simplifyTrack(result.track, grid.segmentIsWater)).map(point),
        isochrones: result.isochrones.map((iso) => ({
          time: new Date(iso.timeMs).toISOString(),
          lines: splitOverLand(iso.coordinates, grid.segmentIsWater)
            .map((line) => line.map(([lon, lat]) => [Number(lon.toFixed(4)), Number(lat.toFixed(4))])),
        })),
        summary: {
          departure: new Date(departureMs).toISOString(),
          arrival: result.reached ? new Date(last.timeMs).toISOString() : null,
          durationHours: Number(((last.timeMs - departureMs) / 3_600_000).toFixed(2)),
          distanceNm: Number(track.slice(1).reduce((sum, p, i) => sum + distanceNm(track[i]!, p), 0).toFixed(1)),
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
