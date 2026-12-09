import type { MultiPolygon } from 'polygon-clipping';

type Bbox = [number, number, number, number];

/** Navigable-water raster for fast segment checks. */
export interface WaterGrid {
  isWater(longitude: number, latitude: number): boolean;
  /** Every sample along a→b (half a cell apart) is water. */
  segmentIsWater(a: [lon: number, lat: number], b: [lon: number, lat: number]): boolean;
  /** Centre of the nearest water cell within `maxDeg` (per axis), or null. */
  nearestWater(longitude: number, latitude: number, maxDeg: number): [number, number] | null;
}

export interface CellRaster {
  bbox: Bbox;
  cell: number;
  cols: number;
  rows: number;
  /** 1 = water, row 0 is the southernmost. */
  cells: Uint8Array;
}

export const emptyRaster = (bbox: Bbox, cell: number): CellRaster => {
  const cols = Math.max(1, Math.ceil((bbox[2] - bbox[0]) / cell));
  const rows = Math.max(1, Math.ceil((bbox[3] - bbox[1]) / cell));
  return { bbox, cell, cols, rows, cells: new Uint8Array(cols * rows) };
};

/** Scanline even-odd fill of a MultiPolygon: `value` is written into every covered cell. */
export const fillPolygons = (raster: CellRaster, polygons: MultiPolygon, value: 0 | 1): void => {
  const { bbox: [west, south], cell, cols, rows, cells } = raster;
  const edges = polygons.flatMap((polygon) => polygon.flatMap((ring) =>
    ring.slice(0, -1).map((point, i) => [point, ring[i + 1]!] as const)));
  for (let row = 0; row < rows; row += 1) {
    const lat = south + (row + 0.5) * cell;
    const crossings = edges
      .filter(([a, b]) => (a[1] > lat) !== (b[1] > lat))
      .map(([a, b]) => a[0] + ((lat - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
      .sort((x, y) => x - y);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const from = Math.max(0, Math.ceil((crossings[i]! - west) / cell - 0.5));
      const to = Math.min(cols - 1, Math.floor((crossings[i + 1]! - west) / cell - 0.5));
      for (let col = from; col <= to; col += 1) cells[row * cols + col] = value;
    }
  }
};

export const toWaterGrid = (raster: CellRaster): WaterGrid => {
  const { bbox: [west, south], cell, cols, rows, cells } = raster;
  const isWater = (longitude: number, latitude: number): boolean => {
    const col = Math.floor((longitude - west) / cell);
    const row = Math.floor((latitude - south) / cell);
    return col >= 0 && col < cols && row >= 0 && row < rows && cells[row * cols + col] === 1;
  };
  return {
    isWater,
    segmentIsWater: ([lon0, lat0], [lon1, lat1]) => {
      const steps = Math.max(1, Math.ceil(Math.hypot(lon1 - lon0, lat1 - lat0) / (cell / 2)));
      for (let i = 0; i <= steps; i += 1) {
        if (!isWater(lon0 + ((lon1 - lon0) * i) / steps, lat0 + ((lat1 - lat0) * i) / steps)) return false;
      }
      return true;
    },
    nearestWater: (longitude, latitude, maxDeg) => {
      const maxCells = Math.ceil(maxDeg / cell);
      const col0 = Math.floor((longitude - west) / cell);
      const row0 = Math.floor((latitude - south) / cell);
      let best: [number, number] | null = null;
      let bestD = Infinity;
      for (let r = Math.max(0, row0 - maxCells); r <= Math.min(rows - 1, row0 + maxCells); r += 1) {
        for (let c = Math.max(0, col0 - maxCells); c <= Math.min(cols - 1, col0 + maxCells); c += 1) {
          const d = (r - row0) ** 2 + (c - col0) ** 2;
          if (cells[r * cols + c] === 1 && d < bestD) {
            bestD = d;
            best = [west + (c + 0.5) * cell, south + (r + 0.5) * cell];
          }
        }
      }
      return best;
    },
  };
};

export const rasterizeWater = (water: MultiPolygon, bbox: Bbox, cellDeg: number): WaterGrid => {
  const raster = emptyRaster(bbox, cellDeg);
  fillPolygons(raster, water, 1);
  return toWaterGrid(raster);
};
