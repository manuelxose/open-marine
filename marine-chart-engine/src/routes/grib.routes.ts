import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import type { BoundingBox } from '../marine-environment/domain/marine-field.js';
import type { GribModel, GribStore } from '../grib/grib-store.js';
import { downloadNomads } from '../grib/nomads.js';

const MODELS: GribModel[] = ['gfs', 'gfswave'];
const MAX_HOURS = 120;

/** Validated download request, or null. Areas are capped so one run stays a few MB. */
export const parseGribDownload = (body: unknown): { model: GribModel; bbox: BoundingBox; hours: number } | null => {
  const { model, bbox, hours } = (body ?? {}) as Record<string, unknown>;
  if (!MODELS.includes(model as GribModel)) return null;
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every((value) => Number.isFinite(value))) return null;
  const [west, south, east, north] = bbox as number[];
  if (west! < -180 || east! > 180 || south! < -90 || north! > 90 || west! >= east! || south! >= north!) return null;
  if (east! - west! > 30 || north! - south! > 30) return null;
  const h = Number(hours);
  if (!Number.isInteger(h) || h < 0 || h > MAX_HOURS) return null;
  return { model: model as GribModel, bbox: [west!, south!, east!, north!], hours: h };
};

export const createGribRouter = (store: GribStore, uploadDir: string, uploadMaxBytes: number): Router => {
  const router = Router();
  const upload = multer({ dest: uploadDir, limits: { fileSize: uploadMaxBytes } });

  router.get('/', async (_req, res, next) => {
    try {
      res.json({ gribs: await store.list() });
    } catch (error) {
      next(error);
    }
  });

  router.post('/import', upload.single('file'), async (req, res, next) => {
    if (!req.file) {
      res.status(400).json({ error: 'missing_file', message: 'Send the GRIB file as multipart field "file".' });
      return;
    }
    try {
      const label = typeof req.body?.label === 'string' && req.body.label.trim() ? req.body.label : req.file.originalname;
      res.status(201).json(await store.import(req.file.path, label, 'upload'));
    } catch (error) {
      next(error);
    } finally {
      await fs.rm(req.file.path, { force: true });
    }
  });

  router.post('/download', async (req, res, next) => {
    const request = parseGribDownload(req.body);
    if (!request) {
      res.status(400).json({
        error: 'invalid_grib_download',
        message: `model must be gfs or gfswave, bbox west,south,east,north up to 30° per axis, hours 0–${MAX_HOURS}.`,
      });
      return;
    }
    const file = path.join(uploadDir, `nomads-${Date.now()}.grb2`);
    try {
      const run = await downloadNomads(request.model, request.bbox, request.hours);
      await fs.mkdir(uploadDir, { recursive: true });
      await fs.writeFile(file, run.bytes);
      const name = request.model === 'gfs' ? 'GFS wind' : 'GFS-Wave';
      const cycle = `${run.cycle.toISOString().slice(0, 13).replace('T', ' ')}Z`;
      res.status(201).json(await store.import(file, `${name} ${cycle} +${run.leads.at(-1)}h`, request.model));
    } catch (error) {
      next(error);
    } finally {
      await fs.rm(file, { force: true });
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      res.status((await store.delete(req.params.id)) ? 204 : 404).end();
    } catch (error) {
      next(error);
    }
  });

  return router;
};
