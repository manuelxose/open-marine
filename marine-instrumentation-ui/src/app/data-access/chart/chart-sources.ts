import type { StyleSpecification } from 'maplibre-gl';
import { buildEncCellsStyle, type EncCell, type EncDisplaySettings } from './enc-style';
import { OSM_TILES } from './chart-engine-urls';
import type { EngineChartSource } from './chart-engine-api.service';
import type { PackageManifest } from './chart-remote-catalog.service';

export type ChartSourceKind = 'raster' | 'vector' | 'bathymetry';

export interface ChartSourceDefinition {
  id: string;
  label: string;
  kind: ChartSourceKind;
  style?: StyleSpecification;
  styleUrl?: string;
  description?: string;
  available?: boolean;
  local?: boolean;
  /** Its images only come through the chart engine. */
  needsEngine?: boolean;
  /** WGS84 [west, south, east, north] for regional sources. */
  bounds?: [number, number, number, number];
}

export const DEFAULT_CHART_SOURCE_ID = 'osm-raster';
export const NAUTICAL_CHART_SOURCE_ID = 'nautical';
export const LOCAL_RASTER_CHART_SOURCE_ID = 'local-raster';
export const BATHYMETRY_CHART_SOURCE_ID = 'bathymetry';
export const GEBCO_CHART_SOURCE_ID = 'gebco';
export const NOAA_WMS_CHART_SOURCE_ID = 'noaa-wms';
export const IHM_WMS_CHART_SOURCE_ID = 'ihm-enc-wms';
export const EMODNET_CHART_SOURCE_ID = 'emodnet-bathymetry';

const OSM_RASTER_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    'osm-raster': {
      type: 'raster',
      tiles: [OSM_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: '(c) OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-raster',
      type: 'raster',
      source: 'osm-raster',
    },
  ],
};

export const NAUTICAL_RASTER_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    'osm-base': {
      type: 'raster',
      tiles: [OSM_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
    'openseamap-overlay': {
      type: 'raster',
      tiles: ['http://localhost:8088/proxy/xyz/openseamap/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '&copy; <a href="https://www.openseamap.org">OpenSeaMap</a> contributors',
      minzoom: 8,
      maxzoom: 18,
    },
  },
  layers: [
    {
      id: 'osm-base-layer',
      type: 'raster',
      source: 'osm-base',
    },
    {
      id: 'openseamap-overlay-layer',
      type: 'raster',
      source: 'openseamap-overlay',
      paint: {
        'raster-opacity': 0.9,
        'raster-fade-duration': 0,
      },
      minzoom: 8,
    },
  ],
};

const GEBCO_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    'gebco-bathymetry': {
      type: 'raster',
      tiles: ['http://localhost:8088/proxy/wms/gebco/{z}/{x}/{y}.png'],
      tileSize: 256,
      minzoom: 0,
      maxzoom: 18,
      attribution: 'GEBCO',
    },
  },
  layers: [
    {
      id: 'gebco-bathymetry-layer',
      type: 'raster',
      source: 'gebco-bathymetry',
    },
  ],
};

// NOAA draws nothing in world views or outside US waters: the base map keeps the user oriented there.
const NOAA_WMS_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    ...OSM_RASTER_STYLE.sources,
    'noaa-wms': {
      type: 'raster',
      tiles: ['http://localhost:8088/proxy/wms/noaa-wms/{z}/{x}/{y}.png'],
      tileSize: 256,
      minzoom: 0,
      maxzoom: 18,
      attribution: 'NOAA Office of Coast Survey',
    },
  },
  layers: [
    ...OSM_RASTER_STYLE.layers,
    {
      id: 'noaa-wms-layer',
      type: 'raster',
      source: 'noaa-wms',
    },
  ],
};

/** A national chart over the base map, which keeps the user oriented beyond its coverage. */
const nationalChartStyle = (
  id: string,
  attribution: string,
  layers: string[],
  zooms: { minzoom: number; maxzoom: number },
): StyleSpecification => ({
  version: 8,
  sources: {
    ...OSM_RASTER_STYLE.sources,
    ...Object.fromEntries(layers.map((path, index) => [`${id}-${index}`, {
      type: 'raster' as const,
      tiles: [`http://localhost:8088/proxy/${path}/{z}/{x}/{y}.png`],
      tileSize: 256,
      ...zooms,
      attribution,
    }])),
  },
  layers: [
    ...OSM_RASTER_STYLE.layers,
    ...layers.map((_, index) => ({ id: `${id}-${index}-layer`, type: 'raster' as const, source: `${id}-${index}` })),
  ],
});

export const buildIhmWmsStyle = (chartEngineApiUrl: string): StyleSpecification => {
  const baseUrl = chartEngineApiUrl.replace(/\/$/, '');
  const ihmAttribution = '(c) Instituto Hidrografico de la Marina. Not valid for official navigation.';

  return {
    version: 8,
    sources: {
      'ihm-enc-wmts': {
        type: 'raster',
        tiles: [`${baseUrl}/proxy/xyz/ihm-enc-wmts/{z}/{x}/{y}.png`],
        tileSize: 256,
        minzoom: 0,
        maxzoom: 21,
        attribution: ihmAttribution,
      },
    },
    layers: [
      {
        id: 'ihm-chart-background',
        type: 'background',
        paint: {
          // MapLibre paint cannot consume theme tokens; neutral chart-water fallback.
          'background-color': '#d8e7e7',
        },
      },
      {
        id: 'ihm-enc-wmts-layer',
        type: 'raster',
        source: 'ihm-enc-wmts',
        paint: {
          'raster-opacity': 1,
          'raster-fade-duration': 220,
          'raster-resampling': 'linear',
        },
        minzoom: 0,
        maxzoom: 24,
      },
    ],
    transition: {
      duration: 180,
      delay: 0,
    },
  };
};

/**
 * Built-in styles are serializable MapLibre specifications. Rewrite legacy
 * localhost chart-engine URLs at the application boundary so phones/tablets
 * always request tiles from the configured Raspberry host.
 */
export const bindChartEngineUrl = (
  style: StyleSpecification,
  chartEngineApiUrl: string,
): StyleSpecification => {
  const baseUrl = chartEngineApiUrl.replace(/\/$/, '');
  const serialized = JSON.stringify(style).replaceAll('http://localhost:8088', baseUrl);
  return JSON.parse(serialized) as StyleSpecification;
};

export const CHART_SOURCES: ChartSourceDefinition[] = [
  {
    id: DEFAULT_CHART_SOURCE_ID,
    label: 'OpenStreetMap (OSM)',
    kind: 'raster',
    style: OSM_RASTER_STYLE,
    description: 'OpenStreetMap base map.',
    available: true,
  },
  {
    id: 'satellite',
    label: 'Satellite',
    kind: 'raster',
    description: 'ESRI World Imagery satellite tiles.',
    available: true,
  },
  {
    id: NAUTICAL_CHART_SOURCE_ID,
    label: 'OpenSeaMap',
    kind: 'raster',
    style: NAUTICAL_RASTER_STYLE,
    description: 'OpenStreetMap + OpenSeaMap nautical overlay with buoys, lights, hazards.',
    available: true,
  },
  {
    id: GEBCO_CHART_SOURCE_ID,
    label: 'GEBCO Bathymetry',
    kind: 'bathymetry',
    style: GEBCO_STYLE,
    description: 'Global bathymetry from GEBCO 2026.',
    available: true,
    needsEngine: true,
  },
  {
    // Listed here so it can be picked before the engine runs; its style comes from the engine's catalogue.
    id: EMODNET_CHART_SOURCE_ID,
    label: 'EMODnet Bathymetry',
    kind: 'bathymetry',
    description: 'Live EMODnet bathymetry through the chart-engine WMS proxy and disk cache.',
    available: true,
    needsEngine: true,
  },
  {
    id: NOAA_WMS_CHART_SOURCE_ID,
    label: 'NOAA Charts (USA)',
    kind: 'raster',
    style: NOAA_WMS_STYLE,
    description: 'Official NOAA chart display for US waters.',
    available: true,
    needsEngine: true,
    bounds: [-179, 18, -65, 72],
  },
  {
    id: IHM_WMS_CHART_SOURCE_ID,
    label: 'IHM Spain RasterENC (current)',
    kind: 'raster',
    description: 'Current unified RasterENC WMTS from the IHM, including all published detail levels through zoom 21. Not valid for official navigation.',
    available: true,
    needsEngine: true,
    bounds: [-20, 25, 6, 46],
  },
  {
    id: 'kartverket-charts',
    label: 'Kartverket Charts (Norway)',
    kind: 'raster',
    style: nationalChartStyle('kartverket-charts', '&copy; Kartverket', ['xyz/kartverket-charts'], { minzoom: 0, maxzoom: 18 }),
    description: 'Norwegian nautical charts. Not valid for official navigation.',
    needsEngine: true,
    bounds: [2, 57, 32, 72],
  },
  {
    id: 'traficom-charts',
    label: 'Traficom Charts (Finland)',
    kind: 'raster',
    style: nationalChartStyle(
      'traficom-charts',
      'Source: Traficom, CC BY 4.0. Not for navigational use.',
      ['xyz/traficom-coastal', 'xyz/traficom-series'],
      { minzoom: 5, maxzoom: 15 },
    ),
    description: 'Finnish coastal charts and chart series, lakes included. Not valid for official navigation.',
    needsEngine: true,
    bounds: [19, 59, 31, 69],
  },
  {
    id: 'bsh-charts',
    label: 'BSH Charts (Germany)',
    kind: 'raster',
    style: nationalChartStyle(
      'bsh-charts',
      '&copy; BSH. Not for navigational use.',
      ['wms/bsh-skinoftheearth', 'wms/bsh-hydrography', 'wms/bsh-aidsandservices'],
      { minzoom: 5, maxzoom: 18 },
    ),
    description: 'German depths, hazards and aids to navigation. Not valid for official navigation.',
    needsEngine: true,
    bounds: [3, 53, 15, 56],
  },
  {
    id: 'chs-nonna',
    label: 'CHS NONNA Bathymetry (Canada)',
    kind: 'bathymetry',
    style: nationalChartStyle(
      'chs-nonna',
      'Canadian Hydrographic Service (NONNA). Not for navigational use.',
      ['wms/chs-nonna'],
      { minzoom: 0, maxzoom: 18 },
    ),
    description: 'Canadian bathymetry at 10 and 100 m. Not valid for official navigation.',
    needsEngine: true,
    bounds: [-141, 41, -52, 84],
  },
];

/** An engine vector chart as an ENC cell, with the S-52 metadata the import writes into the MBTiles. */
export const encCellFromChart = (chart: EngineChartSource): EncCell => {
  const scale = Number(chart.metadata?.['enc_compilation_scale']);
  const contours = chart.metadata?.['enc_depth_contours']?.split(',').map(Number).filter(Number.isFinite);
  const bounds = parseEngineBounds(chart.metadata?.['bounds']);
  return {
    id: chart.id,
    tileUrl: chart.tileUrl ?? '',
    ...(Number.isFinite(scale) && scale > 0 ? { compilationScale: scale } : {}),
    ...(contours?.length ? { contours } : {}),
    ...(bounds ? { bounds } : {}),
    ...(chart.maxZoom ? { maxZoom: chart.maxZoom } : {}),
  };
};

// shortcut: each cell adds about 25 map layers, so only the nearest ones are joined; load cells as the map moves if passages need more.
const MAX_QUILTED_CELLS = 24;

/** Distance in degrees between the areas of two charts, 0 if they touch. */
const gapBetween = (a: EngineChartSource, b: EngineChartSource): number => {
  const [boxA, boxB] = [a, b].map((chart) => parseEngineBounds(chart.metadata?.['bounds']));
  if (!boxA || !boxB) return Infinity;
  return Math.max(0, boxB[0] - boxA[2], boxA[0] - boxB[2], boxB[1] - boxA[3], boxA[1] - boxB[3]);
};

/** Installed ENC cells to quilt with `chart`: the nearest vector charts the engine imported from S-57. */
export const encCellsFor = (chart: EngineChartSource, charts: EngineChartSource[]): EncCell[] => [
  chart,
  ...charts
    .filter((other) => other.id !== chart.id && other.kind === 'vector' && other.available
      && other.tileUrl && other.metadata?.['enc_compilation_scale'])
    .map((other) => ({ other, gap: gapBetween(chart, other) }))
    .sort((a, b) => a.gap - b.gap)
    .slice(0, MAX_QUILTED_CELLS - 1)
    .map(({ other }) => other),
].map(encCellFromChart);

export const buildEngineChartStyle = (
  chart: EngineChartSource,
  display: EncDisplaySettings,
  charts: EngineChartSource[] = [chart],
): StyleSpecification => {
  const tileUrl = chart.tileUrl ?? '';
  const bounds = parseEngineBounds(chart.metadata?.['bounds']);
  if (chart.kind === 'vector') {
    return buildEncCellsStyle(encCellsFor(chart, charts), display);
  }

  const sourceId = `engine-${chart.id}`;
  const rasterLayer = {
    id: `${sourceId}-layer`,
    type: 'raster' as const,
    source: sourceId,
    paint: {
      'raster-opacity': chart.kind === 'bathymetry' ? 0.62 : 1,
      'raster-fade-duration': 0,
    },
  };

  if (chart.kind === 'bathymetry') {
    return {
      version: 8,
      sources: {
        'osm-base': {
          type: 'raster',
          tiles: [OSM_TILES],
          tileSize: 256,
          maxzoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        },
        [sourceId]: {
          type: 'raster',
          tiles: [tileUrl],
          tileSize: 256,
          minzoom: chart.minZoom ?? 4,
          maxzoom: chart.maxZoom ?? 16,
          attribution: chart.attribution ?? chart.label,
          ...(bounds ? { bounds } : {}),
        },
      },
      layers: [
        {
          id: 'bathymetry-osm-base-layer',
          type: 'raster',
          source: 'osm-base',
        },
        rasterLayer,
      ],
    };
  }

  return {
    version: 8,
    sources: {
      [sourceId]: {
        type: 'raster',
        tiles: [tileUrl],
        tileSize: 256,
        minzoom: chart.minZoom ?? 0,
        maxzoom: chart.maxZoom ?? 18,
        attribution: chart.attribution ?? chart.label,
        ...(bounds ? { bounds } : {}),
      },
    },
    layers: [rasterLayer],
  };
};

export const buildChartPackageStyle = (
  manifest: PackageManifest,
  charts: EngineChartSource[],
  display: EncDisplaySettings,
): StyleSpecification => {
  const chartById = new Map(charts.map((chart) => [chart.id, chart]));
  const readyLayers = manifest.layers
    .filter((layer) => layer.state === 'ready' && layer.chartId)
    .map((layer) => ({ layer, chart: chartById.get(layer.chartId!) }))
    .filter((entry): entry is { layer: typeof entry.layer; chart: EngineChartSource } => Boolean(entry.chart?.available));

  const style: StyleSpecification = {
    version: 8,
    sources: {
      'package-osm-base': {
        type: 'raster',
        tiles: [OSM_TILES],
        tileSize: 256,
        maxzoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      },
    },
    layers: [{ id: 'package-osm-base-layer', type: 'raster', source: 'package-osm-base' }],
  };

  for (const { layer, chart } of readyLayers.filter((entry) => entry.chart.kind !== 'vector')) {
    if (!chart.tileUrl) continue;
    const sourceId = `package-${safeStyleId(layer.id)}`;
    style.sources[sourceId] = {
      type: 'raster',
      tiles: [chart.tileUrl],
      tileSize: 256,
      minzoom: chart.minZoom ?? layer.minZoom ?? 0,
      maxzoom: chart.maxZoom ?? layer.maxZoom ?? 18,
      attribution: chart.attribution ?? layer.attribution,
    };
    style.layers.push({
      id: `${sourceId}-layer`,
      type: 'raster',
      source: sourceId,
      paint: {
        'raster-opacity': layer.role === 'bathymetry' ? 0.68 : 1,
        'raster-fade-duration': 0,
      },
    });
  }

  const officialEnc = readyLayers.find(({ layer, chart }) => layer.role === 'official-enc' && chart.kind === 'vector');
  if (officialEnc?.chart.tileUrl) {
    const encStyle = buildEncCellsStyle([encCellFromChart(officialEnc.chart)], display, { osmBase: false });
    Object.assign(style.sources, encStyle.sources);
    if (encStyle.glyphs) style.glyphs = encStyle.glyphs;
    style.layers.push(...encStyle.layers);
  }
  return style;
};

const safeStyleId = (value: string): string => value.replace(/[^a-zA-Z0-9_-]/g, '-');

const parseEngineBounds = (
  value: string | undefined,
): [number, number, number, number] | undefined => {
  const bounds = value?.split(',').map(Number);
  return bounds?.length === 4 && bounds.every(Number.isFinite)
    ? bounds as [number, number, number, number]
    : undefined;
};

const DEFAULT_CHART_SOURCE = CHART_SOURCES[0]!;

export const resolveChartSource = (id?: string): ChartSourceDefinition => {
  if (!id) {
    return DEFAULT_CHART_SOURCE;
  }
  return CHART_SOURCES.find((source) => source.id === id) ?? DEFAULT_CHART_SOURCE;
};
