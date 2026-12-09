import type { MultiPolygon } from 'polygon-clipping';
import { elevationAt, type BathymetryResult } from './bathymetry.js';
import { emptyRaster, fillPolygons, toWaterGrid, type CellRaster, type WaterGrid } from './water-grid.js';

type Bbox = [number, number, number, number];
type Position = [number, number];

export interface RoutingGridInput {
  bbox: Bbox;
  safetyDepthM: number;
  bathymetry: BathymetryResult | null;
  /** Indexed ENC for the area: where it covers, it replaces the depth model. */
  enc: { coverage: MultiPolygon; water: MultiPolygon } | null;
  /** ENC dangers for the safety depth (land, shallow areas, rocks, wrecks, obstructions). */
  hazards: Array<{ geometry: { type: string; coordinates: unknown } }>;
  /** Last resort when there is neither a depth model nor ENC (the coarse world mask). */
  fallbackWater: () => MultiPolygon;
}

export interface RoutingGrid {
  grid: WaterGrid;
  /** What decided water vs land, best first. */
  sources: string[];
  coarse: boolean;
}

const asPolygons = (geometry: { type: string; coordinates: unknown }): MultiPolygon =>
  geometry.type === 'Polygon' ? [geometry.coordinates as MultiPolygon[number]]
    : geometry.type === 'MultiPolygon' ? geometry.coordinates as MultiPolygon : [];

const points = (geometry: { type: string; coordinates: unknown }): Position[] => {
  if (geometry.type === 'Point') return [geometry.coordinates as Position];
  if (geometry.type === 'MultiPoint') return geometry.coordinates as Position[];
  return [];
};

const lines = (geometry: { type: string; coordinates: unknown }): Position[][] =>
  geometry.type === 'LineString' ? [geometry.coordinates as Position[]]
    : geometry.type === 'MultiLineString' ? geometry.coordinates as Position[][] : [];

/** Blocks the cell under a position and, with `clearance`, its eight neighbours. */
const block = (raster: CellRaster, [lon, lat]: Position, clearance: boolean): void => {
  const col = Math.floor((lon - raster.bbox[0]) / raster.cell);
  const row = Math.floor((lat - raster.bbox[1]) / raster.cell);
  const k = clearance ? 1 : 0;
  for (let r = row - k; r <= row + k; r += 1) {
    for (let c = col - k; c <= col + k; c += 1) {
      if (r >= 0 && r < raster.rows && c >= 0 && c < raster.cols) raster.cells[r * raster.cols + c] = 0;
    }
  }
};

const traceLine = (raster: CellRaster, line: Position[], clearance: boolean): void => {
  for (let i = 1; i < line.length; i += 1) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (raster.cell / 2)));
    for (let s = 0; s <= steps; s += 1) block(raster, [a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps], clearance);
  }
};

export const buildRoutingGrid = (input: RoutingGridInput): RoutingGrid => {
  const { bbox, bathymetry, enc, safetyDepthM } = input;
  const span = Math.max(bbox[2] - bbox[0], bbox[3] - bbox[1]);
  let cell = bathymetry?.grid.cell ?? Math.max(0.002, span / 600);
  if (enc) cell = Math.min(cell, Math.max(0.001, span / 1000));
  const raster = emptyRaster(bbox, cell);
  const sources: string[] = [];
  let coarse = false;

  if (bathymetry) {
    for (let row = 0; row < raster.rows; row += 1) {
      const lat = bbox[1] + (row + 0.5) * cell;
      for (let col = 0; col < raster.cols; col += 1) {
        const elevation = elevationAt(bathymetry.grid, bbox[0] + (col + 0.5) * cell, lat);
        // Unknown (NaN) counts as land.
        if (elevation < 0 && -elevation >= safetyDepthM) raster.cells[row * raster.cols + col] = 1;
      }
    }
    sources.push(bathymetry.source);
  } else if (!enc) {
    fillPolygons(raster, input.fallbackWater(), 1);
    sources.push('world coastline 1:50M');
    coarse = true;
  }

  if (enc) {
    const encWater = emptyRaster(bbox, cell);
    fillPolygons(encWater, enc.water, 1);
    const covered = emptyRaster(bbox, cell);
    fillPolygons(covered, enc.coverage, 1);
    for (let i = 0; i < raster.cells.length; i += 1) {
      if (covered.cells[i] === 1) raster.cells[i] = encWater.cells[i]!;
    }
    sources.unshift('ENC');
  }

  for (const { geometry } of input.hazards) {
    const polygons = asPolygons(geometry);
    fillPolygons(raster, polygons, 0);
    // The fill only takes cells whose centre is inside: also block every cell the outline touches, and give
    // dangers smaller than two cells (an obstruction, a rock awash) the same clearance as a point.
    for (const ring of polygons.flat()) {
      const lons = ring.map((p) => p[0]);
      const lats = ring.map((p) => p[1]);
      const small = Math.max(Math.max(...lons) - Math.min(...lons), Math.max(...lats) - Math.min(...lats)) < 2 * cell;
      traceLine(raster, ring as Position[], small);
    }
    for (const point of points(geometry)) block(raster, point, true);
    for (const line of lines(geometry)) traceLine(raster, line, true);
  }
  return { grid: toWaterGrid(raster), sources, coarse };
};
