import type { FillLayerSpecification, LineLayerSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import { buildEncCellsStyle, encOverzoom, safetyContour, scaleToZoom, type EncCell, type EncDisplaySettings } from './enc-style';
import { S52_COLOURS, s52SymbolSpec, s52SymbolSvg } from './s52-presentation';

const display = (overrides: Partial<EncDisplaySettings> = {}): EncDisplaySettings => ({
  layers: {
    showDepthAreas: true, showDepthContours: true, showBuoys: true, showHazards: true,
    showAnchorages: true, showTSS: true, showLights: true,
  },
  shallowContour: 1,
  safetyDepth: 2,
  deepContour: 10,
  palette: 'day',
  depthUnit: 'm',
  ...overrides,
});
const harbour: EncCell = {
  id: 'harbour', tileUrl: '/h/{z}/{x}/{y}.pbf', compilationScale: 12000,
  contours: [0, 1.8, 3.6, 5.4, 9.1], bounds: [-118.2, 33.6, -118.0, 33.8],
};
const approach: EncCell = { id: 'approach', tileUrl: '/a/{z}/{x}/{y}.pbf', compilationScale: 80000 };

describe('S-52 ENC style', () => {
  it('uses the cell safety contour, the shallowest contour at or deeper than the safety depth', () => {
    expect(safetyContour(harbour, 2)).toBe(3.6);
    expect(safetyContour(harbour, 20)).toBeUndefined();

    const style = buildEncCellsStyle([harbour], display());
    const contour = style.layers.find((layer) => layer.id === 'enc-harbour-safety-contour') as LineLayerSpecification;
    expect(JSON.stringify(contour.filter)).toContain('3.6');
    const areas = style.layers.find((layer) => layer.id === 'enc-harbour-depth-areas') as FillLayerSpecification;
    expect(JSON.stringify(areas.paint?.['fill-color'])).toContain('3.6');
  });

  it('has no safety contour line for a cell imported without contour metadata', () => {
    const style = buildEncCellsStyle([approach], display());
    expect(style.layers.some((layer) => layer.id === 'enc-approach-safety-contour')).toBe(false);
  });

  it('quilts coarse to fine, each cell masking what is below its coverage', () => {
    const ids = buildEncCellsStyle([harbour, approach], display()).layers.map((layer) => layer.id);
    expect(ids[0]).toBe('enc-osm-base-layer');
    expect(ids[1]).toBe('enc-approach-coverage');
    expect(ids.indexOf('enc-harbour-coverage')).toBeGreaterThan(ids.lastIndexOf('enc-approach-buoys'));
  });

  it('takes colours and symbol names from the palette', () => {
    const night = buildEncCellsStyle([harbour], display({ palette: 'night' }));
    const land = night.layers.find((layer) => layer.id === 'enc-harbour-land') as FillLayerSpecification;
    expect(land.paint?.['fill-color']).toBe(S52_COLOURS.night.LANDA);
    const buoys = night.layers.find((layer) => layer.id === 'enc-harbour-buoys') as SymbolLayerSpecification;
    expect(JSON.stringify(buoys.layout?.['icon-image'])).toContain('s52:night:boy');
  });

  it('hides features below their SCAMIN', () => {
    const style = buildEncCellsStyle([harbour], display());
    const soundings = style.layers.find((layer) => layer.id === 'enc-harbour-soundings') as SymbolLayerSpecification;
    expect(JSON.stringify(soundings.filter)).toContain('scamin');
  });

  it('flags overzoom past 2x the compilation scale of the cell under the centre', () => {
    const native = scaleToZoom(12000);
    expect(encOverzoom([harbour, approach], [-118.1, 33.7], native + 0.5)).toBeNull();
    expect(encOverzoom([harbour, approach], [-118.1, 33.7], native + 2.1)).toEqual({ cellId: 'harbour', factor: 4 });
    expect(encOverzoom([harbour], [-117, 33.7], native + 3)).toBeNull();
  });
});

describe('S-52 symbols', () => {
  it('builds a striped buoy from shape, colours and pattern', () => {
    const spec = s52SymbolSpec('s52:day:boy:3:3,1:2');
    expect(spec?.body?.vertical).toBe(true);
    expect(spec?.body?.colours).toEqual([S52_COLOURS.day.CHRED, S52_COLOURS.day.CHWHT]);
    expect(s52SymbolSvg(spec!)).toContain(`fill="${S52_COLOURS.day.CHRED}"`);
  });

  it('ignores image names that are not S-52 symbols', () => {
    expect(s52SymbolSpec('vessel-icon')).toBeNull();
    expect(s52SymbolSpec('s52:sepia:boy:1:3:')).toBeNull();
  });
});
