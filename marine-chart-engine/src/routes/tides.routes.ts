import { Router } from 'express';
import { TideStationNotFoundError, type TideService } from '../services/tide.service.js';
import type { BoundingBox } from '../marine-environment/domain/marine-field.js';

export const parseBbox = (value: unknown): BoundingBox | null => {
  const parts = typeof value === 'string' ? value.split(',').map(Number) : [];
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) return null;
  const [west, south, east, north] = parts as BoundingBox;
  return west < east && south < north && west >= -180 && east <= 180 && south >= -90 && north <= 90 ? [west, south, east, north] : null;
};

export const createTidesRouter = (tides: TideService): Router => {
  const router = Router();

  router.get('/stations', async (req, res, next) => {
    const bbox = parseBbox(req.query['bbox']);
    if (!bbox) {
      res.status(400).json({ error: 'INVALID_BBOX', message: 'bbox must be west,south,east,north in degrees' });
      return;
    }
    try {
      res.json(await tides.stations(bbox));
    } catch (error) {
      next(error);
    }
  });

  router.get('/stations/:id', async (req, res, next) => {
    const from = typeof req.query['from'] === 'string' ? Date.parse(req.query['from']) : Date.now();
    const hours = req.query['hours'] === undefined ? 24 : Number(req.query['hours']);
    if (!Number.isFinite(from) || !Number.isInteger(hours) || hours < 1 || hours > 72) {
      res.status(400).json({ error: 'INVALID_TIDE_WINDOW', message: 'from must be an ISO time and hours 1–72' });
      return;
    }
    try {
      res.json(await tides.window(req.params.id, from, hours));
    } catch (error) {
      if (error instanceof TideStationNotFoundError) {
        res.status(404).json({ error: 'TIDE_STATION_NOT_FOUND', message: error.message });
        return;
      }
      next(error);
    }
  });

  return router;
};
