/**
 * Depth/elevation grids for routing, fetched per passage area and cached on disk (so a passage planned
 * in harbour still routes offline). EMODnet DTM (~115 m, European seas, depths to LAT) first, then
 * NOAA ETOPO 2022 (15″ ≈ 460 m, global). Elevation in metres: negative is water. Not a nautical chart.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface ElevationGrid {
  /** Centre of the first column / first (northernmost) row, and the cell size, in degrees. */
  west: number;
  north: number;
  cell: number;
  cols: number;
  rows: number;
  values: Float32Array;
}

export interface BathymetryResult {
  source: 'EMODnet DTM' | 'ETOPO 2022';
  grid: ElevationGrid;
}

type Bbox = [west: number, south: number, east: number, north: number];

const EMODNET_WCS = 'https://ows.emodnet-bathymetry.eu/wcs';
const EMODNET_CELL = 1 / 960;
const EMODNET_BOUNDS: Bbox = [-36, 15, 43, 90];
const ETOPO_GRIDDAP = 'https://coastwatch.pfeg.noaa.gov/erddap/griddap/ETOPO_2022_v1_15s';
const ETOPO_CELL = 1 / 240;
const TIMEOUT_MS = 90_000;

/** Nearest-cell elevation, NaN outside the grid. */
export const elevationAt = (grid: ElevationGrid, lon: number, lat: number): number => {
  const col = Math.round((lon - grid.west) / grid.cell);
  const row = Math.round((grid.north - lat) / grid.cell);
  return col >= 0 && col < grid.cols && row >= 0 && row < grid.rows ? grid.values[row * grid.cols + col]! : Number.NaN;
};

const numbersAfter = (lines: string[], first: number): Float32Array =>
  Float32Array.from(lines.slice(first).join(' ').trim().split(/\s+/), Number);

/** GeoServer WCS `text/plain`: a header with the grid range and affine transform, then rows north to south. */
export const parseEmodnetText = (text: string): ElevationGrid => {
  const range = /GridEnvelope2D\[0\.\.(\d+), 0\.\.(\d+)\]/.exec(text);
  const param = (name: string) => Number(new RegExp(`"${name}", (-?[\\d.E-]+)\\]`).exec(text)?.[1]);
  const lines = text.split('\n');
  const first = lines.findIndex((line) => line.trim() === 'Band 0:') + 1;
  if (!range || first <= 0) throw new Error('Unexpected EMODnet grid format');
  const grid = {
    west: param('elt_0_2'), north: param('elt_1_2'), cell: param('elt_0_0'),
    cols: Number(range[1]) + 1, rows: Number(range[2]) + 1, values: numbersAfter(lines, first),
  };
  if (![grid.west, grid.north, grid.cell].every(Number.isFinite) || grid.values.length !== grid.cols * grid.rows) {
    throw new Error('Incomplete EMODnet grid');
  }
  return grid;
};

/** ESRI ASCII grid (ERDDAP `.esriAscii`): rows north to south. */
export const parseEsriAscii = (text: string): ElevationGrid => {
  const lines = text.split('\n');
  const header: Record<string, number> = {};
  let first = 0;
  for (; first < lines.length && /^[a-z_]+\s/i.test(lines[first]!); first += 1) {
    const [key, value] = lines[first]!.trim().split(/\s+/);
    header[key!.toLowerCase()] = Number(value);
  }
  const { ncols, nrows, xllcenter, yllcenter, cellsize, nodata_value: nodata } = header;
  if (![ncols, nrows, xllcenter, yllcenter, cellsize].every(Number.isFinite)) throw new Error('Unexpected ESRI ASCII grid');
  const values = numbersAfter(lines, first).map((v) => (v === nodata ? Number.NaN : v));
  if (values.length !== ncols! * nrows!) throw new Error('Incomplete ESRI ASCII grid');
  return { west: xllcenter!, north: yllcenter! + (nrows! - 1) * cellsize!, cell: cellsize!, cols: ncols!, rows: nrows!, values };
};

const inside = (bbox: Bbox, outer: Bbox): boolean =>
  bbox[0] >= outer[0] && bbox[2] <= outer[2] && bbox[1] >= outer[1] && bbox[3] <= outer[3];

export class BathymetryService {
  constructor(
    private readonly cacheDir: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly onWrite: () => void = () => undefined,
  ) {}

  /**
   * Elevation for the area, at most `maxCells` per axis: the bbox is rounded out to 0.25° and the
   * resolution to a power-of-two stride so nearby passages share the cache. Null when no source answers
   * and nothing is cached.
   */
  async grid(bboxIn: Bbox, maxCells = 1000): Promise<BathymetryResult | null> {
    const bbox = bboxIn.map((v, i) => (i < 2 ? Math.floor(v * 4) / 4 : Math.ceil(v * 4) / 4)) as Bbox;
    const span = Math.max(bbox[2] - bbox[0], bbox[3] - bbox[1]);
    const stride = (cell: number) => 2 ** Math.max(0, Math.ceil(Math.log2(span / cell / maxCells)));
    const candidates: Array<{ source: BathymetryResult['source']; stride: number; load: () => Promise<ElevationGrid> }> = [];
    if (inside(bbox, EMODNET_BOUNDS)) {
      const s = stride(EMODNET_CELL);
      candidates.push({ source: 'EMODnet DTM', stride: s, load: () => this.emodnet(bbox, s) });
    }
    const s = stride(ETOPO_CELL);
    candidates.push({ source: 'ETOPO 2022', stride: s, load: () => this.etopo(bbox, s) });

    for (const candidate of candidates) {
      const file = path.join(this.cacheDir, 'bathymetry', `${candidate.source.replace(/\W+/g, '-')}_${bbox.join('_')}_x${candidate.stride}.json`);
      const cached = this.read(file);
      if (cached) return { source: candidate.source, grid: cached };
      try {
        const grid = await candidate.load();
        this.write(file, grid);
        return { source: candidate.source, grid };
      } catch {
        // Next source; EMODnet has no data outside European seas.
      }
    }
    return null;
  }

  private async text(url: string): Promise<string> {
    const response = await this.fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
  }

  private async emodnet(bbox: Bbox, stride: number): Promise<ElevationGrid> {
    const url = `${EMODNET_WCS}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=emodnet__mean&format=text/plain`
      + `&subset=Lat(${bbox[1]},${bbox[3]})&subset=Long(${bbox[0]},${bbox[2]})${stride > 1 ? `&scaleFactor=${1 / stride}` : ''}`;
    const grid = parseEmodnetText(await this.text(url));
    // EMODnet answers exactly 0 where it has no survey (open ocean): leave those areas to ETOPO.
    const zeros = grid.values.reduce((n, v) => (v === 0 ? n + 1 : n), 0);
    if (zeros > grid.values.length * 0.01) throw new Error('EMODnet has no data for part of this area');
    return grid;
  }

  private async etopo(bbox: Bbox, stride: number): Promise<ElevationGrid> {
    const url = `${ETOPO_GRIDDAP}.esriAscii?z%5B(${bbox[3]}):${stride}:(${bbox[1]})%5D%5B(${bbox[0]}):${stride}:(${bbox[2]})%5D`;
    return parseEsriAscii(await this.text(url));
  }

  private read(file: string): ElevationGrid | null {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as Omit<ElevationGrid, 'values'> & { values: string };
      const bytes = Buffer.from(saved.values, 'base64');
      // Copy: a decoded Buffer may sit at an offset that is not a multiple of 4.
      return { ...saved, values: new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)) };
    } catch {
      return null;
    }
  }

  private write(file: string, grid: ElevationGrid): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const values = Buffer.from(grid.values.buffer, grid.values.byteOffset, grid.values.byteLength).toString('base64');
    const temporary = `${file}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify({ ...grid, values }));
    fs.renameSync(temporary, file);
    this.onWrite();
  }
}
