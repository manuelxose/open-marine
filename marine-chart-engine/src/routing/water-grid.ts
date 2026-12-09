import type { MultiPolygon } from 'polygon-clipping';

/** Water raster of a MultiPolygon (scanline even-odd fill), for fast segment checks. */
export interface WaterGrid {
  isWater(longitude: number, latitude: number): boolean;
  /** Every sample along a→b (half a cell apart) is water. */
  segmentIsWater(a: [lon: number, lat: number], b: [lon: number, lat: number]): boolean;
}

export const rasterizeWater = (water: MultiPolygon, bbox: [number, number, number, number], cellDeg: number): WaterGrid => {
  const [west, south, east, north] = bbox;
  const cols = Math.max(1, Math.ceil((east - west) / cellDeg));
  const rows = Math.max(1, Math.ceil((north - south) / cellDeg));
  const cells = new Uint8Array(cols * rows);
  const edges = water.flatMap((polygon) => polygon.flatMap((ring) =>
    ring.slice(0, -1).map((point, i) => [point, ring[i + 1]!] as const)));
  for (let row = 0; row < rows; row += 1) {
    const lat = south + (row + 0.5) * cellDeg;
    const crossings = edges
      .filter(([a, b]) => (a[1] > lat) !== (b[1] > lat))
      .map(([a, b]) => a[0] + ((lat - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
      .sort((x, y) => x - y);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const from = Math.max(0, Math.ceil((crossings[i]! - west) / cellDeg - 0.5));
      const to = Math.min(cols - 1, Math.floor((crossings[i + 1]! - west) / cellDeg - 0.5));
      for (let col = from; col <= to; col += 1) cells[row * cols + col] = 1;
    }
  }
  const isWater = (longitude: number, latitude: number): boolean => {
    const col = Math.floor((longitude - west) / cellDeg);
    const row = Math.floor((latitude - south) / cellDeg);
    return col >= 0 && col < cols && row >= 0 && row < rows && cells[row * cols + col] === 1;
  };
  return {
    isWater,
    segmentIsWater: ([lon0, lat0], [lon1, lat1]) => {
      const steps = Math.max(1, Math.ceil(Math.hypot(lon1 - lon0, lat1 - lat0) / (cellDeg / 2)));
      for (let i = 0; i <= steps; i += 1) {
        if (!isWater(lon0 + ((lon1 - lon0) * i) / steps, lat0 + ((lat1 - lat0) * i) / steps)) return false;
      }
      return true;
    },
  };
};
