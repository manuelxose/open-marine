import type { EncDisplaySettings } from '../../data-access/chart/enc-style';
import { S52_COLOURS, s52SymbolSpec, s52SymbolSvg } from '../../data-access/chart/s52-presentation';
import type { LegendCategory, LegendEntry, LegendSymbol } from './chart-legend-data';

/**
 * The ENC legend category, built from the same palette, symbols and depth contours as the chart
 * style, so it always matches what the map draws.
 */
export function encLegendCategory(d: EncDisplaySettings): LegendCategory {
  const c = S52_COLOURS[d.palette];
  const depth = (metres: number): string => d.depthUnit === 'ft'
    ? `${Math.round(metres * 3.28084)} ft`
    : `${Number(metres.toFixed(1))} m`;
  const image = (name: string): LegendSymbol => {
    const spec = s52SymbolSpec(`s52:${d.palette}:${name}`);
    return { type: 'image', src: spec ? `data:image/svg+xml,${encodeURIComponent(s52SymbolSvg(spec))}` : '' };
  };
  const entry = (id: string, symbol: LegendSymbol, standard: string, searchTokens: string[] = []): LegendEntry => ({
    id,
    nameKey: `legend.enc.${id}`,
    descriptionKey: `legend.enc.${id}_desc`,
    symbol,
    standard,
    searchTokens: ['enc', 's-52', ...searchTokens],
  });
  const swatch = (colour: string): LegendSymbol => ({ type: 'color-swatch', color: colour, border: c.DEPCN });

  return {
    id: 'enc',
    nameKey: 'legend.categories.enc',
    icon: 'depth',
    descriptionKey: 'legend.categories.enc_desc',
    entries: [
      entry('intertidal', swatch(c.DEPIT), 'DEPIT', ['intertidal', 'drying']),
      entry('very_shallow', swatch(c.DEPVS), `DEPVS · < ${depth(d.shallowContour)}`, ['shallow', 'poco fondo']),
      entry('shallow', swatch(c.DEPMS), `DEPMS · ${depth(d.shallowContour)}–${depth(d.safetyDepth)}`, ['shallow']),
      entry('medium', swatch(c.DEPMD), `DEPMD · ${depth(d.safetyDepth)}–${depth(d.deepContour)}`, ['medium']),
      entry('deep', swatch(c.DEPDW), `DEPDW · ≥ ${depth(d.deepContour)}`, ['deep', 'profundo']),
      entry('safety_contour', { type: 'line', color: c.DEPSC, width: 2.5 }, `DEPSC · ≥ ${depth(d.safetyDepth)}`, ['safety', 'seguridad', 'contour']),
      entry('contour', { type: 'line', color: c.DEPCN, width: 1 }, 'DEPCN', ['contour', 'veril']),
      entry('sounding_shallow', { type: 'text-badge', text: '1.8', color: c.SNDG2 }, 'SNDG2', ['sounding', 'sonda']),
      entry('sounding_deep', { type: 'text-badge', text: '12', color: c.SNDG1 }, 'SNDG1', ['sounding', 'sonda']),
      entry('isolated_danger', image('isodgr'), 'ISODGR01', ['danger', 'peligro']),
      entry('wreck', image('wreck'), 'WRECKS', ['wreck', 'pecio']),
      entry('rock', image('rock'), 'UWTROC', ['rock', 'roca']),
      entry('obstruction', image('obstrn'), 'OBSTRN', ['obstruction']),
      entry('buoy_can', image('boy:2:3:'), 'BOYSHP 2', ['buoy', 'boya', 'can']),
      entry('buoy_cone', image('boy:1:4:'), 'BOYSHP 1', ['buoy', 'boya', 'cone']),
      entry('beacon', image('bcn:1:2,6,2:1'), 'BCN*', ['beacon', 'baliza']),
      entry('light', image('lit:3'), 'LIGHTS', ['light', 'luz']),
      entry('anchorage', image('achare'), 'ACHARE', ['anchorage', 'fondeadero']),
      entry('restricted', { type: 'line', color: c.TRFCD, width: 1.5, dashArray: '4 3' }, 'RESARE', ['restricted']),
      entry('cable', { type: 'line', color: c.TRFCD, width: 1, dashArray: '2 2' }, 'CBLSUB', ['cable', 'pipe']),
    ],
  };
}
