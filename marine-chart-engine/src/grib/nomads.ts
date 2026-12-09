import type { BoundingBox } from '../marine-environment/domain/marine-field.js';
import type { GribModel } from './grib-store.js';

const BASE = 'https://nomads.ncep.noaa.gov/cgi-bin';

const PRODUCTS: Record<GribModel, {
  script: string;
  dir: (day: string, hh: string) => string;
  file: (hh: string, lead: string) => string;
  params: string[];
}> = {
  // GFS 0.25°: 10 m wind and surface gust.
  gfs: {
    script: 'filter_gfs_0p25.pl',
    dir: (day, hh) => `/gfs.${day}/${hh}/atmos`,
    file: (hh, lead) => `gfs.t${hh}z.pgrb2.0p25.f${lead}`,
    params: ['var_UGRD=on', 'var_VGRD=on', 'var_GUST=on', 'lev_10_m_above_ground=on', 'lev_surface=on'],
  },
  // GFS-Wave (WAVEWATCH III) 0.25°: significant height, primary wave and wind sea.
  gfswave: {
    script: 'filter_gfswave.pl',
    dir: (day, hh) => `/gfs.${day}/${hh}/wave/gridded`,
    file: (hh, lead) => `gfswave.t${hh}z.global.0p25.f${lead}.grib2`,
    params: ['var_HTSGW=on', 'var_DIRPW=on', 'var_PERPW=on', 'var_WVHGT=on', 'var_WVDIR=on', 'var_WVPER=on', 'lev_surface=on'],
  },
};

export const nomadsUrl = (model: GribModel, cycle: Date, leadHours: number, bbox: BoundingBox): string => {
  const product = PRODUCTS[model];
  const day = cycle.toISOString().slice(0, 10).replace(/-/g, '');
  const hh = String(cycle.getUTCHours()).padStart(2, '0');
  const lead = String(leadHours).padStart(3, '0');
  // Grid-aligned area a little larger than asked, so the edges are covered.
  const snap = (value: number, up: boolean) => (up ? Math.ceil(value * 4) : Math.floor(value * 4)) / 4;
  const query = [
    `dir=${encodeURIComponent(product.dir(day, hh))}`,
    `file=${product.file(hh, lead)}`,
    ...product.params,
    'subregion=',
    `leftlon=${snap(bbox[0], false)}`,
    `rightlon=${snap(bbox[2], true)}`,
    `toplat=${snap(bbox[3], true)}`,
    `bottomlat=${snap(bbox[1], false)}`,
  ];
  return `${BASE}/${product.script}?${query.join('&')}`;
};

/** Latest cycles first: a run is published about 3.5–5 h after its nominal time. */
export const candidateCycles = (now: Date, count = 4): Date[] => {
  const start = new Date(now.getTime() - 4 * 3_600_000);
  start.setUTCMinutes(0, 0, 0);
  start.setUTCHours(Math.floor(start.getUTCHours() / 6) * 6);
  return Array.from({ length: count }, (_, index) => new Date(start.getTime() - index * 6 * 3_600_000));
};

const isGrib = (bytes: Uint8Array) => bytes.length > 4 && String.fromCharCode(...bytes.subarray(0, 4)) === 'GRIB';

export interface NomadsDownload {
  model: GribModel;
  cycle: Date;
  bytes: Buffer;
  leads: number[];
}

/**
 * Downloads one model run for an area, every 3 h up to `hours`, as one GRIB2 stream (GRIB messages
 * concatenate). Requests are sequential to stay well inside NOMADS' fair-use limits.
 */
export const downloadNomads = async (
  model: GribModel,
  bbox: BoundingBox,
  hours: number,
  options: { fetcher?: typeof fetch; now?: Date; onProgress?: (done: number, total: number) => void } = {},
): Promise<NomadsDownload> => {
  const { fetcher = fetch, now = new Date(), onProgress = () => {} } = options;
  const total = Math.floor(hours / 3) + 1;
  const get = async (url: string): Promise<Uint8Array | null> => {
    const response = await fetcher(url, {
      headers: { 'User-Agent': 'OpenMarine-ChartEngine/0.1' },
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return isGrib(bytes) ? bytes : null;
  };

  for (const cycle of candidateCycles(now)) {
    const first = await get(nomadsUrl(model, cycle, 0, bbox));
    if (!first) continue;
    const chunks = [first];
    const leads = [0];
    onProgress(1, total);
    for (let lead = 3; lead <= hours; lead += 3) {
      const chunk = await get(nomadsUrl(model, cycle, lead, bbox));
      if (!chunk) break; // run still being published: keep what is there
      chunks.push(chunk);
      leads.push(lead);
      onProgress(leads.length, total);
    }
    return { model, cycle, bytes: Buffer.concat(chunks), leads };
  }
  throw new Error(`NOMADS upstream returned no ${model} run for the last 24 h`);
};
