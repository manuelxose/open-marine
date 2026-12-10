import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { GeoJSONVT, type GeoJSONVTTile } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import Database from 'better-sqlite3';
import { MBTilesGenerator } from '../download/mbtiles-generator.js';
import { S57Cell, readCompilationScale, type EncCellInfo, type S57Geometry } from './s57-cell.js';
import { S57_CLASS_BY_CODE, S57_LAYERS } from './s57-layers.js';

export interface EncFeature {
  objectClass: string;
  layer: string;
  geometry: S57Geometry;
  properties: Record<string, unknown>;
}

type Bounds = [west: number, south: number, east: number, north: number];

const MIN_ZOOM = 4;
const MAX_ZOOM = 16;
/**
 * Zooms are written in these groups. Each tile at the start of a group is read on its own from the index, with
 * no more detail than the group shows, so the memory used does not grow with the chart.
 */
const ZOOM_GROUPS = [4, 8, 10, 12, 14];
const EXTENT = 4096;
const BUFFER = 64;
/** Scale denominator at zoom 0, as in the UI's enc-style.ts. */
const SCALE_AT_Z0 = 559_082_264;
/** The UI draws these layers from a later zoom: one less here, as a tile also serves the next zoom. */
const LAYER_MIN_ZOOM: Record<string, number> = { soundings: 10, seabed: 12, moorings: 12 };

const scaleToZoom = (scale: number): number => Math.log2(SCALE_AT_Z0 / scale) - 1;

/** Detail beyond two zooms past the compilation scale is not in the chart: the client enlarges the last tiles. */
export const maxZoomForScale = (scale: number | undefined): number =>
  scale ? Math.min(MAX_ZOOM, Math.max(8, Math.ceil(scaleToZoom(scale)) + 2)) : MAX_ZOOM;

/** Base cells (.000) under a file or folder, each with its updates in order. */
export const findCells = (source: string): Array<{ base: string; updates: string[] }> => {
  const files = fs.statSync(source).isDirectory()
    ? fs.readdirSync(source, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name))
    : [source];
  if (files.length === 1) return [{ base: files[0]!, updates: [] }];
  return files.filter((file) => path.extname(file) === '.000').sort().map((base) => {
    const stem = base.slice(0, -3).toUpperCase();
    const numbers = files.filter((file) => file.slice(0, -3).toUpperCase() === stem && /\.(?!000)\d{3}$/.test(file)).sort();
    return { base, updates: numbers };
  });
};

const readCell = ({ base, updates }: { base: string; updates: string[] }): S57Cell => {
  updates.forEach((file, index) => {
    const expected = `.${String(index + 1).padStart(3, '0')}`;
    if (path.extname(file) !== expected) throw new Error(`S-57 update sequence is incomplete: expected ${expected}`);
  });
  return new S57Cell(fs.readFileSync(base), updates.map((file) => fs.readFileSync(file)));
};

/** Every mapped object of a cell, ready for the tiles and the hazard index. */
export function* encFeatures(cell: S57Cell): Generator<EncFeature> {
  for (const { objectCode, geometry, attributes } of cell.read(new Set(S57_CLASS_BY_CODE.keys()))) {
    const { objectClass, layer } = S57_CLASS_BY_CODE.get(objectCode)!;
    const properties = normalizeEncProperties({
      ...attributes,
      objectClass,
      chartLayer: layer,
      // Compilation scale of the cell, for scale-band quilting in the client.
      ...(cell.info.compilationScale ? { cscl: cell.info.compilationScale } : {}),
    });
    const points = geometry.type === 'MultiPoint' ? geometry.coordinates : geometry.type === 'Point' ? [geometry.coordinates] : null;
    if (!points) {
      yield { objectClass, layer, geometry, properties };
      continue;
    }
    for (const point of points) {
      const depth = point[2] ?? properties['valsou'];
      yield {
        objectClass,
        layer,
        geometry: { type: 'Point', coordinates: point },
        properties: typeof depth === 'number' ? { ...properties, depth } : properties,
      };
    }
  }
}

/** Symbology attributes read as numbers when they hold a single value (lists stay "1,3"). */
const NUMERIC_ENC_ATTRIBUTES = [
  'drval1', 'drval2', 'valdco', 'valsou', 'quasou', 'watlev', 'catwrk', 'catobs', 'catcov', 'tecsou', 'status',
  'scamin', 'boyshp', 'bcnshp', 'catlam', 'catcam', 'catspm', 'colpat', 'litchr', 'sigper', 'valnmr',
  'orient', 'verclr', 'height',
];

export const normalizeEncProperties = (input: Record<string, unknown>): Record<string, unknown> => {
  const properties = { ...input };
  for (const key of NUMERIC_ENC_ATTRIBUTES) {
    const value = properties[key];
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) properties[key] = Number(value);
  }
  return properties;
};

/**
 * What the UI needs per chart for S-52 display: the compilation scale (quilting, overzoom) and the
 * contour values present (the safety contour is the shallowest of them at or below the safety depth).
 */
export const encTileMetadata = (cell: EncCellInfo, contours: ReadonlySet<number>): Record<string, string> => ({
  ...(cell.compilationScale ? { enc_compilation_scale: String(cell.compilationScale) } : {}),
  ...(contours.size > 0 ? { enc_depth_contours: [...contours].sort((a, b) => a - b).join(',') } : {}),
});

/**
 * Converts the open S-57 cells under `source` (a .000 file, or the folder of an exchange set) into one
 * vector MBTiles, plus the index and manifest the hazard and update checks read beside it.
 */
export const convertS57 = (request: { chartId: string; label: string; source: string; target: string }): void => {
  // Detailed cells go last, so where cells of two scales overlap the detailed one is drawn on top.
  const sources = findCells(request.source)
    .map((cell) => ({ ...cell, scale: readCompilationScale(fs.readFileSync(cell.base)) }))
    .sort((a, b) => b.scale - a.scale);
  if (sources.length === 0) throw new Error('No S-57 (.000) file was found in the chart package');
  const indexFile = `${request.target}.enc-index.sqlite`;
  for (const file of [request.target, indexFile]) fs.rmSync(file, { force: true });

  const index = new Database(indexFile);
  const output = new MBTilesGenerator(request.target);
  try {
    const { infos, counts, contours, bounds } = writeEncIndex(index, sources);
    if (counts.size === 0) throw new Error('No supported open S-57 layers were converted');

    const scales = infos.flatMap(({ compilationScale }) => compilationScale ?? []);
    const { name: _name, ...single } = infos[0]!;
    const info: EncCellInfo = infos.length === 1 ? single : scales.length > 0 ? { compilationScale: Math.min(...scales) } : {};
    const maxZoom = maxZoomForScale(info.compilationScale);
    output.init();
    output.transaction(() => {
      writeTiles(output, index, bounds, maxZoom);
      output.setMetadata({
        name: request.label,
        type: 'overlay',
        version: '1',
        description: `ENC ${infos.map(({ name }) => name).slice(0, 5).join(', ')}`,
        format: 'pbf',
        bounds: bounds.join(','),
        minzoom: String(MIN_ZOOM),
        maxzoom: String(maxZoom),
        json: JSON.stringify({ vector_layers: S57_LAYERS.map((id) => ({ id, fields: {} })) }),
        ...encTileMetadata(info, contours),
      });
    });
    fs.writeFileSync(`${request.target}.enc-manifest.json`, `${JSON.stringify({
      version: 2,
      chartId: request.chartId,
      sourceCell: infos.length === 1 ? infos[0]!.name : request.chartId,
      cell: info,
      cells: infos,
      updates: sources.flatMap(({ updates }) => updates.map((file) => path.basename(file))),
      importedAt: new Date().toISOString(),
      objectCounts: Object.fromEntries(S57_LAYERS.map((layer) => [layer, counts.get(layer) ?? 0])),
      advisoryOnly: true,
    }, null, 2)}\n`, 'utf8');
  } finally {
    output.close();
    index.close();
  }
};

/** Reads the cells one by one into the hazard index, from which the tiles are then made. */
const writeEncIndex = (database: Database.Database, sources: ReturnType<typeof findCells>): {
  infos: Array<EncCellInfo & { name: string }>;
  counts: Map<string, number>;
  contours: Set<number>;
  bounds: Bounds;
} => {
  database.pragma('temp.cache_size = -100000'); // KB: the tiles read the temporary table over and over
  database.exec(`
    CREATE TABLE enc_features (
      id INTEGER PRIMARY KEY,
      object_class TEXT NOT NULL,
      layer TEXT NOT NULL,
      geometry_json TEXT NOT NULL,
      properties_json TEXT NOT NULL
    );
    CREATE VIRTUAL TABLE enc_features_rtree USING rtree(id, min_lon, max_lon, min_lat, max_lat);
    -- For the tiles only, which read each object many times: SQLite deletes it on closing.
    CREATE TEMP TABLE tile_features (id INTEGER PRIMARY KEY, layer TEXT, scamin REAL, properties TEXT, shape BLOB);
  `);
  const insertFeature = database.prepare(
    'INSERT INTO enc_features(object_class, layer, geometry_json, properties_json) VALUES (?, ?, ?, ?)',
  );
  const insertBounds = database.prepare(
    'INSERT INTO enc_features_rtree(id, min_lon, max_lon, min_lat, max_lat) VALUES (?, ?, ?, ?, ?)',
  );
  const insertTileFeature = database.prepare('INSERT INTO tile_features VALUES (?, ?, ?, ?, ?)');
  const infos: Array<EncCellInfo & { name: string }> = [];
  const counts = new Map<string, number>();
  const contours = new Set<number>();
  let bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const source of sources) {
    const cell = readCell(source);
    infos.push({ name: cell.name || path.basename(source.base), ...cell.info });
    database.transaction(() => {
      for (const { objectClass, layer, geometry, properties } of encFeatures(cell)) {
        const [west, south, east, north] = geometryBounds(geometry);
        bounds = [Math.min(bounds[0], west), Math.min(bounds[1], south), Math.max(bounds[2], east), Math.max(bounds[3], north)];
        const json = JSON.stringify(properties);
        const { lastInsertRowid } = insertFeature.run(objectClass, layer, JSON.stringify(geometry), json);
        insertBounds.run(lastInsertRowid, west, east, south, north);
        const scamin = properties['scamin'];
        insertTileFeature.run(lastInsertRowid, layer, typeof scamin === 'number' ? scamin : null, json, packShape(geometry));
        counts.set(layer, (counts.get(layer) ?? 0) + 1);
        const contour = properties['valdco'];
        if (layer === 'depth_contours' && typeof contour === 'number') contours.add(contour);
      }
    })();
  }
  return { infos, counts, contours, bounds };
};

const longitudeToX = (longitude: number): number => (longitude + 180) / 360;
const latitudeToY = (latitude: number): number => {
  const sin = Math.sin((Math.max(-85.05, Math.min(85.05, latitude)) * Math.PI) / 180);
  return 0.5 - (0.25 * Math.log((1 + sin) / (1 - sin))) / Math.PI;
};
const xToLongitude = (x: number): number => x * 360 - 180;
const yToLatitude = (y: number): number => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

const writeTiles = (output: MBTilesGenerator, index: Database.Database, bounds: Bounds, maxZoom: number): void => {
  if (bounds[0] < -180 || bounds[2] > 180) throw new Error('Invalid S-57 coordinates');
  const query = index.prepare(`
    SELECT layer, scamin, properties, shape
    FROM enc_features_rtree AS box JOIN tile_features USING (id)
    WHERE box.max_lon >= ? AND box.min_lon <= ? AND box.max_lat >= ? AND box.min_lat <= ?
    ORDER BY id
  `);
  const starts = ZOOM_GROUPS.filter((zoom) => zoom <= maxZoom);
  starts.forEach((first, position) => {
    const last = (starts[position + 1] ?? maxZoom + 1) - 1;
    const size = 1 / 2 ** first;
    const margin = (size * BUFFER) / EXTENT;
    for (let x = Math.floor(longitudeToX(bounds[0]) / size); x * size <= longitudeToX(bounds[2]); x += 1) {
      for (let y = Math.floor(latitudeToY(bounds[3]) / size); y * size <= latitudeToY(bounds[1]); y += 1) {
        const box: Bounds = [
          xToLongitude(x * size - margin), yToLatitude((y + 1) * size + margin),
          xToLongitude((x + 1) * size + margin), yToLatitude(y * size - margin),
        ];
        const rows = query.iterate(box[0], box[2], box[1], box[3]) as Iterable<TileFeatureRow>;
        writeGroup(output, layerIndexes(rows, box, last, maxZoom), first, x, y, last, maxZoom);
      }
    }
  });
};

const isShown = (layer: string, scamin: unknown, zoom: number, maxZoom: number): boolean =>
  // The last zoom is enlarged for all the closer ones, so it keeps everything.
  zoom === maxZoom
  || (zoom >= (LAYER_MIN_ZOOM[layer] ?? 0) && (typeof scamin !== 'number' || zoom + 1 >= scaleToZoom(scamin)));

interface TileFeatureRow { layer: string; scamin: number | null; properties: string; shape: Buffer }

const layerIndexes = (rows: Iterable<TileFeatureRow>, box: Bounds, zoom: number, maxZoom: number): Map<string, GeoJSONVT> => {
  const layers = new Map<string, GeoJSON.Feature[]>();
  for (const row of rows) {
    if (!isShown(row.layer, row.scamin, zoom, maxZoom)) continue;
    const geometry = unpackShape(row.shape, box, 360 / 2 ** zoom / EXTENT);
    if (!geometry) continue;
    const feature: GeoJSON.Feature = { type: 'Feature', geometry, properties: JSON.parse(row.properties) as GeoJSON.GeoJsonProperties };
    const list = layers.get(row.layer);
    if (list) list.push(feature);
    else layers.set(row.layer, [feature]);
  }
  return new Map([...layers].map(([layer, features]) => [
    layer,
    new GeoJSONVT({ type: 'FeatureCollection', features }, { maxZoom, indexMaxZoom: 0, buffer: BUFFER, extent: EXTENT }),
  ]));
};

const SHAPE_FACTOR = 1e7;
const SHAPE_TYPES = ['Point', 'MultiLineString', 'MultiPolygon'] as const;

/** Type, then for each polygon its number of rings, then for each ring its number of points and the points. */
const packShape = (geometry: S57Geometry): Buffer => {
  const values: number[] = [];
  const addLine = (line: number[][]): void => {
    values.push(line.length);
    for (const point of line) values.push(Math.round(point[0]! * SHAPE_FACTOR), Math.round(point[1]! * SHAPE_FACTOR));
  };
  const add = (type: number, parts: number[][][][]): void => {
    values.push(type);
    for (const lines of parts) {
      values.push(lines.length);
      lines.forEach(addLine);
    }
  };
  switch (geometry.type) {
    case 'Point': add(0, [[[geometry.coordinates]]]); break;
    case 'MultiPoint': throw new Error('Soundings are written one by one');
    case 'LineString': add(1, [[geometry.coordinates]]); break;
    case 'MultiLineString': add(1, [geometry.coordinates]); break;
    case 'Polygon': add(2, [geometry.coordinates]); break;
    case 'MultiPolygon': add(2, geometry.coordinates); break;
  }
  return Buffer.from(Int32Array.from(values).buffer);
};

/**
 * Leaves out what the tiles of `box` cannot show: vertices and rings that fit in one unit of the tile grid
 * (a sixteenth of a pixel), and runs of vertices beyond the same side of the box.
 */
const unpackShape = (shape: Buffer, box: Bounds, unit: number): GeoJSON.Geometry | null => {
  const values = new Int32Array(Uint8Array.from(shape).buffer);
  const [west, south, east, north] = box.map((side) => side * SHAPE_FACTOR) as Bounds;
  /** One bit per side of the box the point is beyond. */
  const beyond = (x: number, y: number): number =>
    (x < west ? 1 : 0) | (x > east ? 2 : 0) | (y < south ? 4 : 0) | (y > north ? 8 : 0);
  const type = SHAPE_TYPES[values[0]!]!;
  const step = unit * SHAPE_FACTOR;
  const parts: number[][][][] = [];
  for (let offset = 1; offset < values.length;) {
    const lines: number[][][] = [];
    for (let left = values[offset++]!; left > 0; left -= 1) {
      const end = offset + 1 + values[offset]! * 2;
      const line: number[][] = [];
      let keptX = NaN;
      let keptY = NaN;
      let keptSides = 0;
      for (offset += 1; offset < end; offset += 2) {
        const x = values[offset]!;
        const y = values[offset + 1]!;
        const sides = beyond(x, y);
        // The first and the last point always stay.
        if (line.length > 0 && offset + 2 < end) {
          if (Math.abs(x - keptX) <= step && Math.abs(y - keptY) <= step) continue;
          if ((keptSides & sides & beyond(values[offset + 2]!, values[offset + 3]!)) !== 0) continue;
        }
        line.push([x / SHAPE_FACTOR, y / SHAPE_FACTOR]);
        keptX = x;
        keptY = y;
        keptSides = sides;
      }
      lines.push(line);
    }
    if (type !== 'MultiPolygon') parts.push(lines);
    else if (lines[0]!.length >= 4) parts.push(lines.filter((ring) => ring.length >= 4));
  }
  if (parts.length === 0) return null;
  if (type === 'Point') return { type, coordinates: parts[0]![0]![0]! };
  return type === 'MultiLineString' ? { type, coordinates: parts[0]! } : { type, coordinates: parts };
};

const writeGroup = (
  output: MBTilesGenerator,
  layers: Map<string, GeoJSONVT>,
  z: number,
  x: number,
  y: number,
  last: number,
  maxZoom: number,
): void => {
  const tile: Record<string, GeoJSONVTTile> = {};
  let hasContent = false;
  for (const [layer, index] of layers) {
    const content = index.getTile(z, x, y);
    if (!content) continue;
    hasContent = true;
    const features = content.features.filter(({ tags }: { tags: Record<string, unknown> | null }) =>
      isShown(layer, tags?.['scamin'], z, maxZoom));
    if (features.length > 0) tile[layer] = { ...content, features };
  }
  if (!hasContent) return;
  if (Object.keys(tile).length > 0) {
    output.addTile(z, x, 2 ** z - 1 - y, zlib.gzipSync(fromGeojsonVt(tile, { version: 2, extent: EXTENT })));
  }
  if (z === last) return;
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    writeGroup(output, layers, z + 1, x * 2 + dx, y * 2 + dy, last, maxZoom);
  }
};

const geometryBounds = (geometry: S57Geometry): Bounds => {
  const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const visit = (value: unknown): void => {
    const list = value as number[] | unknown[];
    if (typeof list[0] !== 'number') {
      list.forEach(visit);
      return;
    }
    const [longitude, latitude] = list as [number, number];
    bounds[0] = Math.min(bounds[0], longitude);
    bounds[1] = Math.min(bounds[1], latitude);
    bounds[2] = Math.max(bounds[2], longitude);
    bounds[3] = Math.max(bounds[3], latitude);
  };
  visit(geometry.coordinates);
  return bounds;
};
