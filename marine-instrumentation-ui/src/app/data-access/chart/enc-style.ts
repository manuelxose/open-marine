import { GLYPHS_URL, OSM_TILES } from './chart-engine-urls';
import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  StyleSpecification,
} from 'maplibre-gl';
import type { DepthUnit, UserPreferences } from '../../core/preferences/preferences.schema';
import type { ChartSettings, EncLayerConfig } from '../../state/chart/chart-settings.service';
import { S52_COLOURS, type S52Palette } from './s52-presentation';

/**
 * MapLibre style for imported S-57 cells (ADR-002): an S-52 subset driven by the attributes the
 * chart engine keeps in the tiles. Several cells are quilted: coarser cells are drawn first and each
 * finer cell paints an opaque mask over its M_COVR coverage before its own content.
 */

const FONT = ['Noto Sans Regular'];
const FONT_BOLD = ['Noto Sans Bold'];
/** Scale denominator at zoom 0 for 256 px tiles (OGC 0.28 mm pixel); MapLibre zooms use 512 px. */
const SCALE_AT_Z0 = 559_082_264;
const FEET_PER_METRE = 3.28084;

export interface EncDisplaySettings {
  layers: EncLayerConfig;
  shallowContour: number;
  safetyDepth: number;
  deepContour: number;
  palette: S52Palette;
  depthUnit: DepthUnit;
}

/** What the S-52 style depends on: layer toggles, depth contours, theme palette and depth unit. */
export const encDisplaySettings = (settings: ChartSettings, prefs: UserPreferences): EncDisplaySettings => ({
  layers: settings.encLayers,
  shallowContour: settings.shallowContour,
  safetyDepth: settings.safetyDepth,
  deepContour: settings.deepContour,
  palette: prefs.theme,
  depthUnit: prefs.units.depth,
});

export interface EncCell {
  id: string;
  tileUrl: string;
  /** DSID compilation scale (1:n), from the MBTiles metadata the engine writes. */
  compilationScale?: number;
  /** VALDCO values present in the cell, ascending. */
  contours?: number[];
  bounds?: [number, number, number, number];
  /** Last zoom with tiles of its own: MapLibre enlarges them beyond it. */
  maxZoom?: number;
}

/** MapLibre zoom at which the display scale equals 1:scale (latitude ignored). */
export const scaleToZoom = (scale: number): number => Math.log2(SCALE_AT_Z0 / scale) - 1;

/** S-52 safety contour: the shallowest contour in the cell at or deeper than the safety depth. */
export const safetyContour = (cell: EncCell, safetyDepth: number): number | undefined =>
  cell.contours?.find((value) => value >= safetyDepth);

/**
 * Overzoom indication: the most detailed cell under the map centre and how far beyond its
 * compilation scale the map is zoomed. Null below 2× (one zoom level), as S-52 tolerates that.
 */
export const encOverzoom = (
  cells: EncCell[],
  center: [number, number],
  zoom: number,
): { cellId: string; factor: number } | null => {
  const [lon, lat] = center;
  const best = cells
    .filter((cell) => cell.compilationScale && cell.bounds
      && lon >= cell.bounds[0] && lon <= cell.bounds[2] && lat >= cell.bounds[1] && lat <= cell.bounds[3])
    .sort((a, b) => a.compilationScale! - b.compilationScale!)[0];
  if (!best) return null;
  const factor = 2 ** (zoom - scaleToZoom(best.compilationScale!));
  return factor >= 2 ? { cellId: best.id, factor: Math.floor(factor) } : null;
};

const num = (attr: string, fallback = 0): ExpressionSpecification =>
  ['to-number', ['get', attr], fallback];

/** SCAMIN: a feature shows once the display scale is larger than its minimum scale. */
const SCAMIN: FilterSpecification = [
  'any',
  ['!', ['has', 'scamin']],
  ['>=', ['zoom'], ['-', ['log2', ['/', SCALE_AT_Z0, num('scamin', 1)]], 1]],
];
const withScamin = (filter?: FilterSpecification): FilterSpecification =>
  (filter ? ['all', SCAMIN, filter] : SCAMIN) as FilterSpecification;

const LIGHT_CHARACTER: ExpressionSpecification = [
  'match', ['to-string', ['get', 'litchr']],
  '1', 'F', '2', 'Fl', '3', 'LFl', '4', 'Q', '5', 'VQ', '6', 'UQ', '7', 'Iso', '8', 'Oc', '9', 'IQ',
  '10', 'IVQ', '11', 'IUQ', '12', 'Mo', '13', 'FFl', '14', 'FlLFl', '15', 'OcFl', '25', 'Q+LFl',
  '26', 'VQ+LFl', '27', 'UQ+LFl', '28', 'Al',
  '',
];
const LIGHT_COLOUR: ExpressionSpecification = [
  'match', ['to-string', ['get', 'colour']],
  '1', 'W', '3', 'R', '4', 'G', '6', 'Y', '1,3', 'WR', '1,4', 'WG', '3,4', 'RG', '1,3,4', 'WRG',
  '',
];
const SEABED: ExpressionSpecification = [
  'match', ['to-string', ['get', 'natsur']],
  '1', 'M', '2', 'Cy', '3', 'Si', '4', 'S', '5', 'St', '6', 'G', '7', 'P', '8', 'Cb', '9', 'R',
  '11', 'Lv', '14', 'Co', '17', 'Sh', '18', 'Bo',
  '',
];

/** Depth in the display unit, one decimal below 31 as on paper charts. */
const depthText = (attr: string, unit: DepthUnit): ExpressionSpecification => {
  const value: ExpressionSpecification = unit === 'ft' ? ['*', num(attr), FEET_PER_METRE] : num(attr);
  return ['case',
    ['<', value, 31], ['number-format', value, { 'max-fraction-digits': 1 }],
    ['number-format', value, { 'max-fraction-digits': 0 }]];
};

function cellLayers(cell: EncCell, d: EncDisplaySettings): LayerSpecification[] {
  const c = S52_COLOURS[d.palette];
  const source = `enc-${cell.id}`;
  const id = (name: string): string => `${source}-${name}`;
  const on = (sourceLayer: string) => ({ source, 'source-layer': sourceLayer });
  const contour = safetyContour(cell, d.safetyDepth);
  const safety = contour ?? d.safetyDepth;
  const P = d.palette;
  const symbol = (kind: string, ...attrs: string[]): ExpressionSpecification =>
    ['concat', `s52:${P}:${kind}`, ...attrs.flatMap((attr) => [':', ['to-string', ['coalesce', ['get', attr], '']]])] as ExpressionSpecification;
  const halo = { 'text-halo-color': c.DEPDW, 'text-halo-width': 1.2 };
  const nameAtHighZoom: ExpressionSpecification = ['step', ['zoom'], '', 14, ['coalesce', ['get', 'objnam'], '']];
  const aid = (name: string, sourceLayer: string, icon: ExpressionSpecification): LayerSpecification => ({
    id: id(name),
    type: 'symbol',
    ...on(sourceLayer),
    filter: withScamin(),
    layout: {
      'icon-image': icon,
      'icon-allow-overlap': true,
      'icon-offset': [0, -10],
      'text-field': nameAtHighZoom,
      'text-font': FONT_BOLD,
      'text-size': 10,
      'text-anchor': 'left',
      'text-offset': [1, -0.6],
      'text-optional': true,
    },
    paint: { 'text-color': c.CHBLK, ...halo },
  });
  const line = (name: string, sourceLayer: string, colour: string, width: number, dash?: number[], filter?: FilterSpecification): LayerSpecification => ({
    id: id(name),
    type: 'line',
    ...on(sourceLayer),
    filter: withScamin(filter),
    paint: { 'line-color': colour, 'line-width': width, ...(dash ? { 'line-dasharray': dash } : {}) },
  });
  const L = d.layers;

  const layers: LayerSpecification[] = [
    // Quilting mask: hides coarser cells wherever this cell has data.
    { id: id('coverage'), type: 'fill', ...on('coverage'), filter: ['==', num('catcov', 1), 1], paint: { 'fill-color': c.DEPDW } },
  ];
  if (L.showDepthAreas) {
    // SEABED01 four-shade scheme on DRVAL1.
    layers.push({
      id: id('depth-areas'),
      type: 'fill',
      ...on('depth_areas'),
      paint: {
        'fill-color': ['case',
          ['<', num('drval1'), 0], c.DEPIT,
          ['>=', num('drval1'), d.deepContour], c.DEPDW,
          ['>=', num('drval1'), safety], c.DEPMD,
          ['>=', num('drval1'), d.shallowContour], c.DEPMS,
          c.DEPVS],
      },
    });
  }
  layers.push(
    { id: id('land'), type: 'fill', ...on('land'), paint: { 'fill-color': c.LANDA } },
    line('structures', 'structures', c.CHGRD, 2),
  );
  if (L.showTSS) {
    layers.push(
      { id: id('tss'), type: 'fill', ...on('traffic_separation'), paint: { 'fill-color': c.TRFCD, 'fill-opacity': 0.15 } },
      line('fairways', 'fairways', c.CHGRD, 1, [6, 4]),
      line('nav-lines', 'nav_lines', c.CHBLK, 1, undefined, ['!=', ['get', 'objectClass'], 'RECTRC']),
      line('recommended-tracks', 'nav_lines', c.CHBLK, 1, [6, 3], ['==', ['get', 'objectClass'], 'RECTRC']),
    );
  }
  if (L.showAnchorages) {
    layers.push(
      line('restricted', 'restricted_areas', c.TRFCD, 1.2, [4, 3]),
      line('special', 'special_areas', c.TRFCD, 1.2, [4, 3]),
      line('anchorage-line', 'anchorages', c.TRFCD, 1.2, [4, 3]),
      {
        id: id('anchorage-symbol'),
        type: 'symbol',
        ...on('anchorages'),
        minzoom: 11,
        layout: { 'icon-image': `s52:${P}:achare`, 'icon-allow-overlap': true },
      },
    );
  }
  if (L.showHazards) layers.push(line('cables-pipes', 'cables_pipes', c.TRFCD, 1, [2, 2]));
  if (L.showDepthContours) {
    layers.push(line('contours', 'depth_contours', c.DEPCN, 0.6));
    if (contour !== undefined) {
      layers.push(line('safety-contour', 'depth_contours', c.DEPSC, 2, undefined, ['==', num('valdco', -1), contour]));
    }
    layers.push(
      {
        id: id('contour-labels'),
        type: 'symbol',
        ...on('depth_contours'),
        minzoom: 13,
        layout: { 'symbol-placement': 'line', 'text-field': depthText('valdco', d.depthUnit), 'text-font': FONT, 'text-size': 9 },
        paint: { 'text-color': c.DEPCN, ...halo },
      },
    );
  }
  layers.push(line('shoreline', 'shoreline', c.CSTLN, 1.2));
  if (L.showDepthContours) {
    layers.push(
      {
        id: id('soundings'),
        type: 'symbol',
        ...on('soundings'),
        minzoom: 11,
        filter: withScamin(),
        layout: { 'text-field': depthText('depth', d.depthUnit), 'text-font': FONT, 'text-size': 10 },
        paint: { 'text-color': ['case', ['<=', num('depth'), safety], c.SNDG2, c.SNDG1], ...halo },
      },
      {
        id: id('seabed'),
        type: 'symbol',
        ...on('seabed'),
        minzoom: 13,
        filter: withScamin(),
        layout: { 'text-field': SEABED, 'text-font': FONT, 'text-size': 9 },
        paint: { 'text-color': c.CHGRD, ...halo },
      },
    );
  }
  if (L.showHazards) {
    layers.push({
      id: id('hazards'),
      type: 'symbol',
      ...on('hazards'),
      filter: withScamin(),
      layout: {
        // UDWHAZ: a danger shallower than the safety contour is an isolated danger.
        'icon-image': ['case',
          ['all', ['has', 'valsou'], ['<', num('valsou'), safety]], `s52:${P}:isodgr`,
          ['match', ['get', 'objectClass'], 'WRECKS', `s52:${P}:wreck`, 'UWTROC', `s52:${P}:rock`, `s52:${P}:obstrn`]],
        'icon-allow-overlap': true,
      },
    });
  }
  if (L.showBuoys) {
    layers.push({
      id: id('moorings'),
      type: 'symbol',
      ...on('moorings'),
      minzoom: 13,
      filter: withScamin(),
      layout: { 'icon-image': `s52:${P}:moor`, 'icon-allow-overlap': true },
    });
  }
  if (L.showLights) {
    layers.push({
      id: id('lights'),
      type: 'symbol',
      ...on('lights'),
      filter: withScamin(),
      layout: {
        'icon-image': symbol('lit', 'colour'),
        'icon-allow-overlap': true,
        'text-field': ['step', ['zoom'], '', 14, ['concat', LIGHT_CHARACTER, ' ', LIGHT_COLOUR,
          ['case', ['has', 'sigper'], ['concat', ' ', ['to-string', ['get', 'sigper']], 's'], '']]],
        'text-font': FONT,
        'text-size': 9,
        'text-anchor': 'top-left',
        'text-offset': [0.8, 0.6],
        'text-optional': true,
      },
      paint: { 'text-color': c.CHBLK, ...halo },
    });
  }
  if (L.showBuoys) {
    layers.push(
      aid('beacons', 'beacons', symbol('bcn', 'bcnshp', 'colour', 'colpat')),
      aid('buoys', 'buoys', symbol('boy', 'boyshp', 'colour', 'colpat')),
      {
        id: id('topmarks'),
        type: 'symbol',
        ...on('daymarks'),
        filter: withScamin(),
        layout: {
          'icon-image': ['match', ['get', 'objectClass'], 'TOPMAR', symbol('top', 'topshp', 'colour'), symbol('day', 'colour')],
          'icon-allow-overlap': true,
          'icon-offset': [0, -10],
        },
      },
    );
  }
  return layers;
}

/** Brightness cap for the OSM context shown outside ENC coverage, so it does not glare at night. */
const BASE_BRIGHTNESS: Record<S52Palette, number> = { day: 1, dusk: 0.5, night: 0.2 };

export function buildEncCellsStyle(
  cells: EncCell[],
  display: EncDisplaySettings,
  { osmBase = true }: { osmBase?: boolean } = {},
): StyleSpecification {
  // Coarse to fine: the most detailed cell is drawn last, on top.
  const ordered = [...cells].sort((a, b) =>
    (b.compilationScale ?? Number.MAX_SAFE_INTEGER) - (a.compilationScale ?? Number.MAX_SAFE_INTEGER));
  const style: StyleSpecification = { version: 8, glyphs: GLYPHS_URL, sources: {}, layers: [] };
  if (osmBase) {
    style.sources['enc-osm-base'] = {
      type: 'raster',
      tiles: [OSM_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    };
    style.layers.push({
      id: 'enc-osm-base-layer',
      type: 'raster',
      source: 'enc-osm-base',
      paint: { 'raster-saturation': -0.35, 'raster-brightness-max': BASE_BRIGHTNESS[display.palette] },
    });
  }
  for (const cell of ordered) {
    style.sources[`enc-${cell.id}`] = {
      type: 'vector',
      tiles: [cell.tileUrl],
      minzoom: 4,
      maxzoom: cell.maxZoom ?? 16,
      attribution: 'ENC, not for navigation',
      ...(cell.bounds ? { bounds: cell.bounds } : {}),
    };
    style.layers.push(...cellLayers(cell, display));
  }
  return style;
}
