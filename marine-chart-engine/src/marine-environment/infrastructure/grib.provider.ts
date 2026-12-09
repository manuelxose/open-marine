import { readBand, type GribManifest, type GribStore } from '../../grib/grib-store.js';
import type { MarineProvider } from '../application/marine-provider.js';
import { MarineProviderError } from '../application/marine-provider.js';
import type {
  BoundingBox,
  MarineField,
  MarineFieldRequest,
  ProviderCandidate,
} from '../domain/marine-field.js';

const HOUR = 3_600_000;
// A frame answers for this long beyond the first/last valid time.
const EDGE_MS = 1.5 * HOUR;

const intersects = (a: BoundingBox, b: BoundingBox) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const contains = (outer: BoundingBox, inner: BoundingBox) =>
  outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];

const timeRange = (manifest: GribManifest) => [
  Date.parse(manifest.frames[0]!.validTime) - EDGE_MS,
  Date.parse(manifest.frames.at(-1)!.validTime) + EDGE_MS,
] as const;

/** Newest import that has the variable, overlaps the area and spans the time. */
export const pickGrib = (manifests: GribManifest[], request: MarineFieldRequest): GribManifest | null => {
  const time = Date.parse(request.time);
  return manifests.find((manifest) => {
    const [start, end] = timeRange(manifest);
    return manifest.variables.includes(request.variable)
      && intersects(manifest.bbox, request.bbox)
      && time >= start && time <= end;
  }) ?? null;
};

/** The two frames around `time` and the weight of the later one (0 = exactly the earlier frame). */
export const bracketFrames = (manifest: GribManifest, time: number) => {
  const times = manifest.frames.map((frame) => Date.parse(frame.validTime));
  const after = times.findIndex((value) => value >= time);
  if (after === -1) return { before: times.length - 1, after: times.length - 1, weight: 0 };
  if (after === 0) return { before: 0, after: 0, weight: 0 };
  const weight = (time - times[after - 1]!) / (times[after]! - times[after - 1]!);
  return { before: after - 1, after, weight };
};

const lerp = (a: number | null, b: number | null, w: number) =>
  a === null || b === null ? (w < 0.5 ? a : b) : a + (b - a) * w;

// Directions are interpolated as unit vectors so 350° → 10° goes through 0°, not 180°.
const lerpDirection = (a: number | null, b: number | null, w: number) => {
  if (a === null || b === null) return w < 0.5 ? a : b;
  const rad = Math.PI / 180;
  const x = Math.cos(a * rad) * (1 - w) + Math.cos(b * rad) * w;
  const y = Math.sin(a * rad) * (1 - w) + Math.sin(b * rad) * w;
  return ((Math.atan2(y, x) / rad) % 360 + 360) % 360;
};

/** Bilinear value of one component at a point; missing corners are skipped, all missing → null. */
export const sampleRegularGrid = (
  grid: { width: number; height: number; origin: [number, number]; spacing: [number, number] },
  values: Array<number | null>,
  longitude: number,
  latitude: number,
): number | null => {
  const fx = Math.max(0, Math.min(grid.width - 1, (longitude - grid.origin[0]) / grid.spacing[0]));
  const fy = Math.max(0, Math.min(grid.height - 1, (latitude - grid.origin[1]) / grid.spacing[1]));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(grid.width - 1, x0 + 1);
  const y1 = Math.min(grid.height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  let sum = 0;
  let weight = 0;
  for (const [x, y, w] of [[x0, y0, (1 - tx) * (1 - ty)], [x1, y0, tx * (1 - ty)], [x0, y1, (1 - tx) * ty], [x1, y1, tx * ty]] as const) {
    const value = values[y * grid.width + x];
    if (value === null || value === undefined || w === 0) continue;
    sum += value * w;
    weight += w;
  }
  return weight > 0 ? sum / weight : null;
};

export class GribProvider implements MarineProvider {
  readonly id = 'grib';
  readonly label = 'Imported GRIB';
  readonly variables = ['wind', 'waves'] as const;

  constructor(private readonly store: GribStore) {}

  async describe(request: MarineFieldRequest): Promise<ProviderCandidate> {
    const manifest = pickGrib(await this.store.list(), request);
    const step = manifest && manifest.frames.length > 1
      ? (Date.parse(manifest.frames[1]!.validTime) - Date.parse(manifest.frames[0]!.validTime)) / 60_000
      : null;
    return {
      providerId: this.id,
      providerLabel: this.label,
      variable: request.variable,
      health: manifest ? 'available' : 'unavailable',
      coversViewport: manifest !== null,
      spatialResolutionMeters: manifest ? Math.round(manifest.spacing[1] * 111_320) : null,
      temporalResolutionMinutes: step,
      ageMinutes: manifest?.runTime ? Math.round((Date.now() - Date.parse(manifest.runTime)) / 60_000) : null,
      coastalSuitability: 0.3,
      observation: false,
      missingVariables: [],
      latencyMs: null,
      // The user downloaded or imported this forecast on purpose: it wins over automatic sources.
      preferred: manifest !== null,
    };
  }

  async getField(request: MarineFieldRequest): Promise<MarineField> {
    const manifest = pickGrib(await this.store.list(), request);
    if (!manifest) throw new MarineProviderError('NO_COVERAGE', 'No imported GRIB covers this area and time');
    const values = await this.store.values(manifest);
    const { before, after, weight } = bracketFrames(manifest, Date.parse(request.time));
    const band = (frame: number, element: string) => {
      const index = manifest.frames[frame]!.bands[element];
      return index === undefined ? null : readBand(manifest, values, index);
    };
    const mix = (element: string, direction = false) => {
      const a = band(before, element);
      const b = band(after, element);
      if (!a || !b) return a ?? b;
      return a.map((value, i) => (direction ? lerpDirection : lerp)(value, b[i]!, weight));
    };

    const components = request.variable === 'wind' ? windComponents(mix) : waveComponents(mix);
    const validTime = new Date(
      Date.parse(manifest.frames[before]!.validTime) * (1 - weight) + Date.parse(manifest.frames[after]!.validTime) * weight,
    ).toISOString();
    const runTime = manifest.runTime;
    return {
      variable: request.variable,
      metadata: {
        provider: manifest.source === 'upload' ? 'Imported GRIB' : 'NOAA NCEP via NOMADS',
        product: manifest.label,
        model: manifest.source === 'gfs' ? 'GFS 0.25°' : manifest.source === 'gfswave' ? 'GFS-Wave 0.25°' : 'GRIB file',
        datasetId: manifest.id,
        runTime,
        validTime,
        forecastLeadTimeHours: runTime ? Math.round((Date.parse(validTime) - Date.parse(runTime)) / HOUR) : null,
        retrievedAt: manifest.importedAt,
        sourceResolution: {
          value: manifest.spacing[1],
          unit: 'degree',
          approximateMeters: Math.round(manifest.spacing[1] * 111_320),
          label: `${manifest.spacing[1]}° grid`,
        },
        sourceTemporalResolutionMinutes: null,
        boundingBox: manifest.bbox,
        coordinateReferenceSystem: 'EPSG:4326',
        isForecast: true,
        isAnalysis: false,
        isObservation: false,
        isInterpolated: weight > 0,
        quality: 'unknown',
        coverage: contains(manifest.bbox, request.bbox) ? 'complete' : 'partial',
        variables: Object.keys(components),
        directionConvention: 'meteorological-from',
        ...(manifest.source === 'upload' ? {} : {
          sourceUrl: 'https://nomads.ncep.noaa.gov',
          license: 'US Government work (NOAA), public domain',
          attribution: 'NOAA NCEP',
        }),
        ...(weight > 0 ? {
          temporalInterpolation: {
            method: 'linear' as const,
            before: manifest.frames[before]!.validTime,
            after: manifest.frames[after]!.validTime,
            weight,
          },
        } : {}),
      },
      dataGrid: {
        kind: 'regular',
        width: manifest.width,
        height: manifest.height,
        nodeCount: manifest.width * manifest.height,
        origin: manifest.origin,
        spacing: manifest.spacing,
        components,
      },
      renderGrid: null,
    };
  }
}

type Mix = (element: string, direction?: boolean) => Array<number | null> | null;

const windComponents = (mix: Mix): Record<string, Array<number | null>> => {
  const u = mix('UGRD') ?? [];
  const v = mix('VGRD') ?? [];
  const speed = u.map((value, i) => (value === null || v[i] === null ? null : Math.hypot(value, v[i]!)));
  // Meteorological "from": the wind blows from where (-u, -v) points.
  const directionFrom = u.map((value, i) =>
    value === null || v[i] === null ? null : ((Math.atan2(-value, -v[i]!) * 180 / Math.PI) % 360 + 360) % 360);
  return { u, v, speed, directionFrom, ...(mix('GUST') ? { gust: mix('GUST')! } : {}) };
};

const waveComponents = (mix: Mix): Record<string, Array<number | null>> => {
  const out: Record<string, Array<number | null>> = {};
  const add = (name: string, element: string, direction = false) => {
    const values = mix(element, direction);
    if (values) out[name] = values;
  };
  add('significantHeight', 'HTSGW');
  add('directionFrom', 'DIRPW', true);
  add('meanPeriod', 'PERPW');
  add('windSeaHeight', 'WVHGT');
  add('windSeaDirectionFrom', 'WVDIR', true);
  add('windSeaPeriod', 'WVPER');
  return out;
};

