import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { BoundingBox, MarineVariable } from '../marine-environment/domain/marine-field.js';
import type { ProcessRunnerService } from '../services/process-runner.service.js';

export type GribModel = 'gfs' | 'gfswave';

export interface GribFrame {
  validTime: string;
  /** GRIB element (UGRD, HTSGW…) → 0-based band index in the value file. */
  bands: Record<string, number>;
}

export interface GribManifest {
  id: string;
  label: string;
  source: 'upload' | GribModel;
  importedAt: string;
  runTime: string | null;
  bbox: BoundingBox;
  width: number;
  height: number;
  /** Centre of the south-west node; spacing is positive (MarineRegularGrid convention). */
  origin: [number, number];
  spacing: [number, number];
  noData: number | null;
  frames: GribFrame[];
  variables: MarineVariable[];
  sizeBytes: number;
  /** Last valid time: after it the file holds no forecast for "now". */
  expiresAt: string;
}

interface GdalBand {
  band: number;
  noDataValue?: number;
  metadata?: Record<string, Record<string, string>>;
}

interface GdalInfo {
  size: [number, number];
  geoTransform: [number, number, number, number, number, number];
  bands: GdalBand[];
}

// Elements the field provider reads; anything else in the file is ignored.
const WIND = ['UGRD', 'VGRD', 'GUST'];
const WAVES = ['HTSGW', 'DIRPW', 'PERPW', 'WVHGT', 'WVDIR', 'WVPER'];
const MAX_VALUES = 50_000_000;

const isoFromGrib = (value: string | undefined): string | null => {
  if (!value) return null;
  // Epoch seconds; older GDAL builds append " sec UTC", which parseInt ignores.
  const seconds = Number.parseInt(value, 10);
  return Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : null;
};

/** Grid, times and band map of a GRIB file from `gdalinfo -json`. */
export const parseGribInfo = (info: GdalInfo): Omit<GribManifest, 'id' | 'label' | 'source' | 'importedAt' | 'sizeBytes'> => {
  const [width, height] = info.size;
  const [cornerLon, dx, , cornerLat, , dyNegative] = info.geoTransform;
  if (!(width > 0 && height > 0 && dx > 0 && dyNegative < 0)) {
    throw new Error('GRIB grid is not a north-up regular lon/lat grid');
  }
  const dy = -dyNegative;
  let west = cornerLon + dx / 2;
  if (west > 180) west -= 360;
  const north = cornerLat - dy / 2;
  const south = north - (height - 1) * dy;
  const east = west + (width - 1) * dx;

  const frames = new Map<string, GribFrame>();
  let runTime: string | null = null;
  let noData: number | null = null;
  for (const band of info.bands) {
    const meta = band.metadata?.[''] ?? {};
    const element = meta['GRIB_ELEMENT'];
    const validTime = isoFromGrib(meta['GRIB_VALID_TIME']);
    if (!element || !validTime || ![...WIND, ...WAVES].includes(element)) continue;
    // Wind components only at 10 m; a file with several levels keeps that one.
    if ((element === 'UGRD' || element === 'VGRD') && meta['GRIB_SHORT_NAME'] !== '10-HTGL') continue;
    runTime ??= isoFromGrib(meta['GRIB_REF_TIME']);
    if (typeof band.noDataValue === 'number') noData = band.noDataValue;
    const frame = frames.get(validTime) ?? { validTime, bands: {} };
    frame.bands[element] ??= band.band - 1;
    frames.set(validTime, frame);
  }
  const sorted = [...frames.values()].sort((a, b) => a.validTime.localeCompare(b.validTime));
  const has = (...elements: string[]) => sorted.some((frame) => elements.every((element) => element in frame.bands));
  const variables: MarineVariable[] = [
    ...(has('UGRD', 'VGRD') ? ['wind' as const] : []),
    ...(has('HTSGW') ? ['waves' as const] : []),
  ];
  if (variables.length === 0) throw new Error('GRIB file has no 10 m wind (UGRD/VGRD) or wave height (HTSGW)');
  return {
    runTime,
    bbox: [west, south, east, north],
    width,
    height,
    origin: [west, south],
    spacing: [dx, dy],
    noData,
    frames: sorted,
    variables,
    expiresAt: sorted.at(-1)!.validTime,
  };
};

/** One band as rows from south to north, `null` where GRIB had no data (land in a wave model). */
export const readBand = (manifest: GribManifest, values: Float32Array, band: number): Array<number | null> => {
  const { width, height, noData } = manifest;
  const out: Array<number | null> = new Array(width * height);
  for (let row = 0; row < height; row += 1) {
    const gdalRow = height - 1 - row;
    for (let col = 0; col < width; col += 1) {
      const value = values[band * width * height + gdalRow * width + col]!;
      out[row * width + col] = !Number.isFinite(value) || Math.abs(value) > 1e15 || value === noData ? null : value;
    }
  }
  return out;
};

export class GribStore {
  private readonly cache = new Map<string, Float32Array>();

  constructor(
    private readonly dir: string,
    private readonly runner: ProcessRunnerService,
  ) {}

  async list(): Promise<GribManifest[]> {
    let names: string[] = [];
    try {
      names = (await fs.readdir(this.dir)).filter((name) => name.endsWith('.json'));
    } catch {
      return [];
    }
    const manifests = await Promise.all(names.map(async (name) => {
      try {
        return JSON.parse(await fs.readFile(path.join(this.dir, name), 'utf8')) as GribManifest;
      } catch {
        return null;
      }
    }));
    return manifests.filter((m): m is GribManifest => m !== null).sort((a, b) => b.importedAt.localeCompare(a.importedAt));
  }

  async import(sourceFile: string, label: string, source: GribManifest['source']): Promise<GribManifest> {
    await this.runner.assertToolAvailable('gdalinfo');
    await this.runner.assertToolAvailable('gdal_translate');
    await fs.mkdir(this.dir, { recursive: true });
    const id = `grib-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const gribFile = path.join(this.dir, `${id}.grb2`);
    const valueFile = path.join(this.dir, `${id}.f32`);
    await fs.copyFile(sourceFile, gribFile);
    try {
      const info = JSON.parse(await this.runner.capture({ command: 'gdalinfo', args: ['-json', gribFile] })
        .catch(() => { throw new Error('GDAL cannot read this file as GRIB'); })) as GdalInfo;
      const parsed = parseGribInfo(info);
      if (parsed.width * parsed.height * info.bands.length > MAX_VALUES) {
        throw new Error('GRIB file is too large; download a smaller area or fewer hours');
      }
      // ENVI = raw band-sequential float32, readable without a GRIB library.
      await this.runner.run({ command: 'gdal_translate', args: ['-q', '-of', 'ENVI', '-ot', 'Float32', gribFile, valueFile] });
      const header = await fs.readFile(path.join(this.dir, `${id}.hdr`), 'utf8');
      if (!/data type\s*=\s*4/.test(header) || !/interleave\s*=\s*bsq/.test(header) || !/byte order\s*=\s*0/.test(header)) {
        throw new Error('Unexpected ENVI layout from gdal_translate');
      }
      await fs.rm(path.join(this.dir, `${id}.hdr`), { force: true });
      await fs.rm(`${valueFile}.aux.xml`, { force: true });
      const manifest: GribManifest = {
        id,
        label: label.trim() || path.basename(sourceFile),
        source,
        importedAt: new Date().toISOString(),
        sizeBytes: (await fs.stat(gribFile)).size,
        ...parsed,
      };
      await fs.writeFile(path.join(this.dir, `${id}.json`), JSON.stringify(manifest, null, 2));
      return manifest;
    } catch (error) {
      await this.removeFiles(id);
      throw error;
    }
  }

  async delete(id: string): Promise<boolean> {
    if (!/^grib-[a-z0-9-]+$/.test(id)) return false;
    const exists = await fs.access(path.join(this.dir, `${id}.json`)).then(() => true, () => false);
    await this.removeFiles(id);
    return exists;
  }

  async values(manifest: GribManifest): Promise<Float32Array> {
    const cached = this.cache.get(manifest.id);
    if (cached) return cached;
    const buffer = await fs.readFile(path.join(this.dir, `${manifest.id}.f32`));
    // Copy: Float32Array needs 4-byte alignment; ENVI byte order 0 = little-endian, as on x86 and ARM.
    const values = new Float32Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
    this.cache.set(manifest.id, values);
    return values;
  }

  private async removeFiles(id: string): Promise<void> {
    this.cache.delete(id);
    for (const suffix of ['.json', '.grb2', '.f32', '.hdr', '.f32.aux.xml']) {
      await fs.rm(path.join(this.dir, `${id}${suffix}`), { force: true });
    }
  }
}
