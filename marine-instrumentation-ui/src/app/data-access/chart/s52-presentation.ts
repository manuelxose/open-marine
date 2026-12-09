import type { ThemeMode } from '../../core/preferences/preferences.schema';

/**
 * S-52 presentation subset for imported S-57 cells: the colour tables and the point symbols.
 * MapLibre paint cannot read CSS variables, so these colours are the one literal exception to the
 * --gb-* tokens (see scripts/color-literals-baseline.json). The values approximate the S-52 DAY,
 * DUSK and NIGHT tables; this is not a type-approved ECDIS presentation library.
 */
export type S52Palette = ThemeMode;

export type S52Colour =
  | 'NODTA' | 'DEPIT' | 'DEPVS' | 'DEPMS' | 'DEPMD' | 'DEPDW' | 'LANDA' | 'CSTLN' | 'DEPSC' | 'DEPCN'
  | 'SNDG1' | 'SNDG2' | 'CHBLK' | 'CHGRD' | 'CHGRF' | 'CHWHT' | 'CHRED' | 'CHGRN' | 'CHYLW' | 'CHBRN'
  | 'CHMGD' | 'CHMGF' | 'LITRD' | 'LITGN' | 'LITYW' | 'TRFCD' | 'ISDNG';

export const S52_COLOURS: Record<S52Palette, Record<S52Colour, string>> = {
  day: {
    NODTA: '#a3b4b7', DEPIT: '#83b295', DEPVS: '#73b6ef', DEPMS: '#98c5f2', DEPMD: '#bad5e1',
    DEPDW: '#d4eaee', LANDA: '#c9b97a', CSTLN: '#525a5c', DEPSC: '#525a5c', DEPCN: '#7d898c',
    SNDG1: '#7d898c', SNDG2: '#070707', CHBLK: '#070707', CHGRD: '#7d898c', CHGRF: '#a3b4b7',
    CHWHT: '#d4eaee', CHRED: '#f15469', CHGRN: '#68e456', CHYLW: '#f4da48', CHBRN: '#a58e5e',
    CHMGD: '#c545c3', CHMGF: '#d3a6e9', LITRD: '#f15469', LITGN: '#68e456', LITYW: '#f4da48',
    TRFCD: '#c545c3', ISDNG: '#c545c3',
  },
  dusk: {
    NODTA: '#3a4246', DEPIT: '#34503f', DEPVS: '#1e4a78', DEPMS: '#285a88', DEPMD: '#2e4552',
    DEPDW: '#10181c', LANDA: '#5a5030', CSTLN: '#8c9699', DEPSC: '#a8b2b5', DEPCN: '#5f6b6e',
    SNDG1: '#5f6b6e', SNDG2: '#b4bec1', CHBLK: '#b4bec1', CHGRD: '#5f6b6e', CHGRF: '#3a4246',
    CHWHT: '#8c9699', CHRED: '#b83a4b', CHGRN: '#4da841', CHYLW: '#b8a335', CHBRN: '#6e5e3e',
    CHMGD: '#9a3a98', CHMGF: '#5e3f70', LITRD: '#b83a4b', LITGN: '#4da841', LITYW: '#b8a335',
    TRFCD: '#9a3a98', ISDNG: '#b048ae',
  },
  night: {
    NODTA: '#141819', DEPIT: '#0f1c14', DEPVS: '#0a1c33', DEPMS: '#0c2238', DEPMD: '#0a1216',
    DEPDW: '#000000', LANDA: '#1e1a0e', CSTLN: '#3c4446', DEPSC: '#566063', DEPCN: '#262c2e',
    SNDG1: '#262c2e', SNDG2: '#4b5456', CHBLK: '#4b5456', CHGRD: '#262c2e', CHGRF: '#141819',
    CHWHT: '#3c4446', CHRED: '#5a1c24', CHGRN: '#1e4a18', CHYLW: '#4a4214', CHBRN: '#2e2618',
    CHMGD: '#4a1c48', CHMGF: '#241830', LITRD: '#6a2028', LITGN: '#245a1c', LITYW: '#5a5018',
    TRFCD: '#4a1c48', ISDNG: '#6a2a68',
  },
};

/** S-57 COLOUR codes (1 white … 13 pink) to S-52 chart colours. */
const COLOUR_CODE: Record<string, S52Colour> = {
  '1': 'CHWHT', '2': 'CHBLK', '3': 'CHRED', '4': 'CHGRN', '5': 'TRFCD', '6': 'CHYLW', '7': 'CHGRD',
  '8': 'CHBRN', '9': 'CHYLW', '10': 'CHMGD', '11': 'CHYLW', '12': 'CHMGD', '13': 'CHMGF',
};
/** Light flares: white and yellow lights are drawn yellow, as in S-52. */
const LIGHT_CODE: Record<string, S52Colour> = { '1': 'LITYW', '3': 'LITRD', '4': 'LITGN', '6': 'LITYW' };

interface Stroke { d: string; fill?: string; stroke?: string; width?: number }
/** A symbol in a 32×32 box: optional colour bands clipped to a body shape, then strokes on top. */
export interface S52SymbolSpec {
  body?: { d: string; box: [number, number, number, number]; colours: string[]; vertical: boolean };
  strokes: Stroke[];
}

const BUOY_BODY: Record<string, { d: string; box: [number, number, number, number] }> = {
  '1': { d: 'M10 26 L16 10 L22 26 Z', box: [10, 10, 22, 26] }, // conical
  '2': { d: 'M10 13 H22 V26 H10 Z', box: [10, 13, 22, 26] }, // can
  '3': { d: 'M10 20 A6 6 0 1 1 22 20 A6 6 0 1 1 10 20 Z', box: [10, 14, 22, 26] }, // spherical
  '4': { d: 'M13 8 H19 L21 26 H11 Z', box: [11, 8, 21, 26] }, // pillar
  '5': { d: 'M14.5 6 H17.5 V26 H14.5 Z', box: [14.5, 6, 17.5, 26] }, // spar
  '6': { d: 'M9 20 Q16 13 23 20 Q16 27 9 20 Z', box: [9, 16, 23, 24] }, // barrel
};
const BEACON_BODY: Record<string, { d: string; box: [number, number, number, number] }> = {
  '1': { d: 'M15 6 H17 V26 H15 Z', box: [15, 6, 17, 26] }, // stake
  '3': { d: 'M12 26 L14 8 H18 L20 26 Z', box: [12, 8, 20, 26] }, // tower
  '5': { d: 'M13 12 H19 V26 H13 Z', box: [13, 12, 19, 26] }, // pile
};
const TOPMARK: Record<string, string> = {
  '1': 'M12 7 L16 1 L20 7 Z',
  '2': 'M12 1 H20 L16 7 Z',
  '3': 'M13 4 A3 3 0 1 1 19 4 A3 3 0 1 1 13 4 Z',
  '4': 'M14 2.2 A2 2 0 1 1 18 2.2 A2 2 0 1 1 14 2.2 Z M14 6.6 A2 2 0 1 1 18 6.6 A2 2 0 1 1 14 6.6 Z',
  '5': 'M13 1 H19 V7 H13 Z',
  '10': 'M12 0 H20 L16 4 Z M16 4 L20 8 H12 Z',
  '11': 'M16 0 L20 4 H12 Z M12 4 H20 L16 8 Z',
  '13': 'M12 4 L16 0 L20 4 Z M12 8 L16 4 L20 8 Z',
  '14': 'M12 0 H20 L16 4 Z M12 4 H20 L16 8 Z',
};
const POSITION = 'M14.5 26 A1.5 1.5 0 1 1 17.5 26 A1.5 1.5 0 1 1 14.5 26 Z';

const colours = (codes: string, c: Record<S52Colour, string>): string[] =>
  codes.split(',').map((code) => c[COLOUR_CODE[code.trim()] ?? 'CHGRD']);

/**
 * The symbol for a MapLibre image name, `s52:<palette>:<kind>:<params…>`, or null when the name is
 * not ours. Buoys and beacons take shape, COLOUR and COLPAT; COLPAT 2 (vertical stripes) splits the
 * body left to right, anything else in horizontal bands.
 */
export const s52SymbolSpec = (name: string): S52SymbolSpec | null => {
  const [prefix, palette, kind, a = '', b = '', pattern = ''] = name.split(':');
  const c = S52_COLOURS[palette as S52Palette];
  if (prefix !== 's52' || !c) return null;
  const outline = { stroke: c.CHBLK, width: 1 };
  switch (kind) {
    case 'boy':
    case 'bcn': {
      const table = kind === 'boy' ? BUOY_BODY : BEACON_BODY;
      const shape = table[a] ?? (kind === 'boy' ? BUOY_BODY['4']! : BEACON_BODY['1']!);
      return {
        body: { ...shape, colours: colours(b || '7', c), vertical: pattern.split(',')[0] === '2' },
        strokes: [{ d: shape.d, ...outline }, { d: POSITION, fill: c.CHBLK }],
      };
    }
    case 'top':
      return { strokes: [{ d: TOPMARK[a] ?? TOPMARK['5']!, fill: colours(b || '2', c)[0]!, ...outline }] };
    case 'day':
      return { strokes: [{ d: 'M13 2 H19 V8 H13 Z', fill: colours(a || '2', c)[0]!, ...outline }] };
    case 'lit':
      return {
        strokes: [{
          d: 'M16 16 Q24 17 27 23 Q27 28 22 27 Q17 23 16 16 Z',
          fill: c[LIGHT_CODE[a.split(',')[0]!.trim()] ?? 'CHMGD'],
          stroke: c.CHBLK,
          width: 0.75,
        }],
      };
    case 'isodgr':
      return { strokes: [{ d: 'M9 16 A7 7 0 1 1 23 16 A7 7 0 1 1 9 16 Z M11 11 L21 21 M21 11 L11 21', stroke: c.ISDNG, width: 2 }] };
    case 'wreck':
      return { strokes: [{ d: 'M7 16 H25 M16 11 V21 M11 13 V19 M21 13 V19', stroke: c.CHBLK, width: 1.5 }] };
    case 'rock':
      return { strokes: [{ d: 'M10 16 H22 M16 10 V22 M12 12 L20 20 M20 12 L12 20', stroke: c.CHBLK, width: 1.5 }] };
    case 'obstrn':
      return { strokes: [{ d: 'M10 16 A6 6 0 1 1 22 16 A6 6 0 1 1 10 16 Z', stroke: c.CHBLK, width: 1.5 }] };
    case 'achare':
      return { strokes: [{ d: 'M16 7 V24 M12 10 H20 M9 18 Q16 30 23 18', stroke: c.TRFCD, width: 1.5 }] };
    case 'moor':
      return { strokes: [{ d: 'M12 16 A4 4 0 1 1 20 16 A4 4 0 1 1 12 16 Z', stroke: c.CHBLK, width: 1.5 }] };
    default:
      return null;
  }
};

const bands = (spec: NonNullable<S52SymbolSpec['body']>): Array<[number, number, number, number, string]> => {
  const [x0, y0, x1, y1] = spec.box;
  const n = spec.colours.length;
  return spec.colours.map((colour, i) => spec.vertical
    ? [x0 + ((x1 - x0) * i) / n, y0, (x1 - x0) / n, y1 - y0, colour]
    : [x0, y0 + ((y1 - y0) * i) / n, x1 - x0, (y1 - y0) / n, colour]);
};

/** SVG markup of a symbol, for the legend. */
export const s52SymbolSvg = (spec: S52SymbolSpec): string => {
  const body = spec.body
    ? `<clipPath id="b"><path d="${spec.body.d}"/></clipPath><g clip-path="url(#b)">${bands(spec.body)
      .map(([x, y, w, h, fill]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`).join('')}</g>`
    : '';
  const strokes = spec.strokes.map((s) =>
    `<path d="${s.d}" fill="${s.fill ?? 'none'}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.width ?? 1}"` : ''}/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">${body}${strokes}</svg>`;
};

/** Pixels of a symbol, for MapLibre's addImage (it must be synchronous inside styleimagemissing). */
export const s52SymbolImage = (spec: S52SymbolSpec, pixelRatio: number): ImageData | null => {
  const size = Math.round(32 * pixelRatio);
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return null;
  ctx.canvas.width = size;
  ctx.canvas.height = size;
  ctx.scale(pixelRatio, pixelRatio);
  if (spec.body) {
    ctx.save();
    ctx.clip(new Path2D(spec.body.d));
    for (const [x, y, w, h, fill] of bands(spec.body)) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();
  }
  for (const s of spec.strokes) {
    const path = new Path2D(s.d);
    if (s.fill) {
      ctx.fillStyle = s.fill;
      ctx.fill(path);
    }
    if (s.stroke) {
      ctx.strokeStyle = s.stroke;
      ctx.lineWidth = s.width ?? 1;
      ctx.stroke(path);
    }
  }
  return ctx.getImageData(0, 0, size, size);
};
