import type * as maplibregl from 'maplibre-gl';
import { MapLibreEngineService } from './maplibre-engine.service';
import { MapLibreEnvironmentOverlays } from './maplibre-environment-overlays';
import { environmentPopupDetails } from './environment-popup';
import { LanguageService } from '../../../core/services/language.service';

interface FakeMap {
  loaded: boolean;
  sources: Set<string>;
  layers: Set<string>;
  addedLayers: Array<{ id: string; type: string; filter?: unknown; layout?: Record<string, unknown>; paint?: Record<string, unknown> }>;
  paintUpdates: Array<{ layerId: string; property: string; value: unknown }>;
  isStyleLoaded(): boolean;
  getSource(id: string): object | undefined;
  addSource(id: string): void;
  getLayer(id: string): object | undefined;
  addLayer(layer: { id: string; type: string; filter?: unknown; layout?: Record<string, unknown>; paint?: Record<string, unknown> }): void;
  removeLayer(id: string): void;
  removeSource(id: string): void;
  setPaintProperty(layerId: string, property: string, value: unknown): void;
}

interface MapLibreEngineHarness {
  map: FakeMap;
  mapReady: boolean;
  styleGeneration: number;
  styleInitFrames: Set<number>;
  styleInitIdle: number | null;
  styleInitTimer: ReturnType<typeof setTimeout> | null;
  environment: MapLibreEnvironmentOverlays;
  cancelFrame(handle: number): void;
  beginStyleChange(): void;
}

/** Private state of the overlay manager that the tests seed and inspect. */
interface OverlaysHarness {
  weatherApplyFrame: number | null;
  environmentApplyFrame: number | null;
  weatherLayers: Map<string, { tileUrl: string | null; visible: boolean }>;
  environmentVectors: Map<string, { dataUrl: string | null; visible: boolean }>;
  weatherOpacity: number;
}

const fakeMap = (): FakeMap => ({
  loaded: false,
  sources: new Set<string>(),
  layers: new Set<string>(),
  addedLayers: [],
  paintUpdates: [],
  isStyleLoaded() { return this.loaded; },
  getSource(id) { return this.sources.has(id) ? {} : undefined; },
  addSource(id) { this.sources.add(id); },
  getLayer(id) { return this.layers.has(id) ? {} : undefined; },
  addLayer(layer) {
    this.layers.add(layer.id);
    this.addedLayers.push(layer);
  },
  removeLayer(id) { this.layers.delete(id); },
  removeSource(id) { this.sources.delete(id); },
  setPaintProperty(layerId, property, value) {
    this.paintUpdates.push({ layerId, property, value });
  },
});

const createOverlays = (map: FakeMap) => {
  const state = { generation: 20, ready: 19 };
  const overlays = new MapLibreEnvironmentOverlays({
    language: new LanguageService(),
    map: () => map as unknown as maplibregl.Map,
    styleGeneration: () => state.generation,
    canMutateStyle: (generation = state.generation) =>
      generation === state.generation && generation === state.ready,
    requestFrame: () => 0,
    cancelFrame: () => undefined,
  });
  const harness = overlays as unknown as OverlaysHarness;
  harness.weatherLayers = new Map([
    ['wind', { tileUrl: 'http://localhost/weather/{z}/{x}/{y}.png', visible: true }],
  ]);
  return { overlays, harness, state };
};

const createEngine = (map: FakeMap) => {
  const engine = Object.create(MapLibreEngineService.prototype) as MapLibreEngineHarness;
  engine.map = map;
  engine.mapReady = false;
  engine.styleGeneration = 20;
  engine.styleInitFrames = new Set<number>();
  engine.styleInitIdle = null;
  engine.styleInitTimer = null;
  engine.environment = createOverlays(map).overlays;
  engine.cancelFrame = () => undefined;
  return engine;
};

describe('MapLibre style generation guards', () => {
  it('does not mutate sources before style.load or for a stale generation', () => {
    const map = fakeMap();
    const { overlays, state } = createOverlays(map);

    overlays.applyWeatherOverlays(20);
    expect(map.sources.size).toBe(0);

    map.loaded = true;
    overlays.applyWeatherOverlays(19);
    expect(map.sources.size).toBe(0);

    state.ready = 20;
    overlays.applyWeatherOverlays(20);
    expect(map.sources.has('weather-wind')).toBe(true);
    expect(map.layers.has('weather-wind-layer')).toBe(true);
  });

  it('rebuilds the style on a base-map change, because a diffed style never fires style.load', () => {
    const map = fakeMap();
    const calls: unknown[][] = [];
    (map as unknown as { setStyle(...args: unknown[]): void }).setStyle = (...args) => { calls.push(args); };
    const engine = createEngine(map) as unknown as MapLibreEngineService;

    engine.setBaseSource(
      { id: 'osm', style: { version: 8, sources: {}, layers: [] } } as unknown as Parameters<MapLibreEngineService['setBaseSource']>[0],
    );

    expect(calls[0]?.[1]).toEqual({ diff: false });
  });

  it('invalidates twenty consecutive style changes without retaining overlay frames', () => {
    const map = fakeMap();
    const engine = createEngine(map);
    const overlays = engine.environment as unknown as OverlaysHarness;

    for (let index = 0; index < 20; index++) {
      overlays.weatherApplyFrame = index + 1;
      overlays.environmentApplyFrame = index + 21;
      engine.beginStyleChange();
    }

    expect(engine.styleGeneration).toBe(40);
    expect(overlays.weatherApplyFrame).toBeNull();
    expect(overlays.environmentApplyFrame).toBeNull();
  });

  it('renders standard meteorological wind barbs and wave-height symbols', () => {
    const map = fakeMap();
    const { overlays, harness, state } = createOverlays(map);
    map.loaded = true;
    state.ready = 20;
    harness.environmentVectors = new Map([
      ['seaTemperature', { dataUrl: '/temperature.geojson', visible: true }],
      ['wind', { dataUrl: '/wind.geojson', visible: true }],
      ['currents', { dataUrl: '/currents.geojson', visible: true }],
      ['waves', { dataUrl: '/waves.geojson', visible: true }],
      ['marineMask', { dataUrl: '/marine-mask.geojson', visible: true }],
      ['encDepth', { dataUrl: '/depth-overlay.geojson', visible: true }],
    ]);

    overlays.applyEnvironmentVectors(20);

    for (const id of ['seaTemperature', 'currents', 'waves']) {
      const field = map.addedLayers.find((layer) => layer.id === `environment-${id}-layer`);
      expect(field?.type).toBe('fill');
      expect(field?.filter).toEqual(['==', ['get', 'featureType'], 'cell']);
      expect(field?.paint?.['fill-antialias']).toBe(false);
    }

    expect(map.addedLayers.find((layer) => layer.id === 'environment-currents-layer-direction')?.type)
      .toBe('line');
    const wind = map.addedLayers.find((layer) => layer.id === 'environment-wind-layer');
    expect(wind?.type).toBe('symbol');
    expect(wind?.filter).toEqual(['==', ['get', 'featureType'], 'windDirection']);
    expect(wind?.layout?.['icon-rotate']).toEqual(['get', 'directionDeg']);
    expect(wind?.layout?.['icon-image']).toEqual(expect.arrayContaining([
      'step',
      ['get', 'speedKnots'],
      'chart-weather-wind-barb-0',
      2.5,
      'chart-weather-wind-barb-5',
    ]));

    // GRIB speed cells sit under the barbs.
    const windCells = map.addedLayers.find((layer) => layer.id === 'environment-wind-layer-samples');
    expect(windCells?.type).toBe('fill');
    expect(windCells?.filter).toEqual(['==', ['get', 'featureType'], 'windCell']);
    expect(map.addedLayers.indexOf(windCells!)).toBeLessThan(map.addedLayers.indexOf(wind!));

    const waves = map.addedLayers.find((layer) => layer.id === 'environment-waves-layer-direction');
    expect(waves?.type).toBe('symbol');
    expect(waves?.layout?.['icon-image']).toEqual([
      'step', ['get', 'heightMeters'],
      'chart-wave-low',
      1, 'chart-wave-moderate',
      2.5, 'chart-wave-high',
    ]);
    expect(waves?.filter).toEqual(['==', ['get', 'featureType'], 'waveSymbol']);
    expect(waves?.layout?.['icon-size']).toEqual([
      'interpolate', ['linear'], ['zoom'],
      6, ['interpolate', ['linear'], ['get', 'heightMeters'], 0, 0.76, 5, 1.07],
      10, ['interpolate', ['linear'], ['get', 'heightMeters'], 0, 0.96, 5, 1.35],
      14, ['interpolate', ['linear'], ['get', 'heightMeters'], 0, 1.14, 5, 1.61],
    ]);
    expect(waves?.layout?.['icon-rotate']).toEqual(['get', 'directionDeg']);
    expect(map.layers.has('environment-currents-layer-values')).toBe(true);
    expect(map.addedLayers.find((layer) => layer.id === 'environment-marineMask-layer')?.type)
      .toBe('line');
    expect(map.addedLayers.find((layer) => layer.id === 'environment-encDepth-layer')?.filter)
      .toEqual(['==', ['get', 'featureType'], 'depthArea']);
    expect(map.layers.has('environment-encDepth-layer-direction')).toBe(true);
    expect(map.layers.has('environment-encDepth-layer-values')).toBe(true);
    expect(map.layers.has('environment-encDepth-layer-samples')).toBe(true);
  });

  it('updates marine mask and ENC depth opacity using their actual layer types', () => {
    const map = fakeMap();
    const { overlays, harness, state } = createOverlays(map);
    map.loaded = true;
    state.ready = 20;
    harness.environmentVectors = new Map([
      ['marineMask', { dataUrl: '/marine-mask.geojson', visible: true }],
      ['encDepth', { dataUrl: '/depth-overlay.geojson', visible: true }],
    ]);
    overlays.applyEnvironmentVectors(20);

    overlays.setWeatherOpacity(0.5);

    expect(map.paintUpdates).toContainEqual({
      layerId: 'environment-marineMask-layer',
      property: 'line-opacity',
      value: 0.375,
    });
    expect(map.paintUpdates.some((update) =>
      update.layerId === 'environment-encDepth-layer'
      && update.property === 'fill-opacity'
      && Array.isArray(update.value))).toBe(true);
    expect(map.paintUpdates.some((update) =>
      update.layerId === 'environment-encDepth-layer-direction'
      && update.property === 'line-opacity')).toBe(true);
  });
});

describe('Marine condition popup', () => {
  afterEach(() => localStorage.clear());

  it('prioritizes navigational wave values and translates technical properties', () => {
    const language = new LanguageService();
    language.setLanguage('es');
    const details = environmentPopupDetails('waves', {
      heightMeters: 3.2,
      directionDeg: 308.5,
      periodSeconds: 7.9,
      maximumHeight: 5.1,
      primarySwellHeight: 1.8,
      interpolated: true,
      sourceDistanceKm: 2.3,
      featureType: 'cell',
    }, language);

    expect(details.title).toBe('Oleaje');
    expect(details.value).toBe('3.2');
    expect(details.state).toBe('Fuerte marejada');
    expect(details.severity).toBe('caution');
    expect(details.metrics).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: 'Procedencia', value: 'NO · 309°', bearing: 308.5 }),
      expect.objectContaining({ label: 'Periodo medio', value: '7.9 s' }),
      expect.objectContaining({ label: 'Altura máxima', value: '5.1 m' }),
    ]));
    expect(details.provenance).toContain('Interpolado, nodo a 2.3 km');
  });

  it('shows current speed in knots and metres per second', () => {
    const details = environmentPopupDetails('currents', {
      speedKnots: 1.24,
      directionDeg: 181,
      interpolated: false,
    }, new LanguageService());

    expect(details.title).toBe('Surface current');
    expect(details.value).toBe('1.24');
    expect(details.state).toBe('Strong current');
    expect(details.metrics).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: 'Direction', value: 'S · 181°' }),
      expect.objectContaining({ label: 'Speed', value: '0.64 m/s' }),
    ]));
    expect(details.provenance).toBe('Model node');
  });
});

describe('Base map without the chart engine', () => {
  const setup = (engineAnswers: boolean) => {
    const source = { type: 'raster', tiles: ['http://localhost:8088/proxy/xyz/osm/{z}/{x}/{y}.png'], setTiles: vi.fn() };
    const reported: boolean[] = [];
    const engine = Object.assign(Object.create(MapLibreEngineService.prototype), {
      map: { getSource: () => source, getStyle: () => ({ sources: { base: source } }) },
      reloadTimer: null,
      chartEngineUrl: 'http://localhost:8088',
      noBaseMap: false,
      baseMapHandler: (available: boolean) => reported.push(available),
    });
    vi.stubGlobal('fetch', () => (engineAnswers ? Promise.resolve(new Response()) : Promise.reject(new TypeError('Failed to fetch'))));
    const fail = async () => {
      engine.handleMapError({ error: { message: 'Could not load image.' }, sourceId: 'base' });
      await vi.advanceTimersByTimeAsync(100);
    };
    return { engine, source, reported, fail };
  };

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reloads once from the public servers when the engine is down, and reports only if they fail too', async () => {
    const { engine, source, reported, fail } = setup(false);
    await fail();
    await fail(); // queued for the engine before the bypass
    expect(engine.chartEngineDown).toBe(true);
    expect(source.setTiles).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(source.setTiles).toHaveBeenCalledOnce();
    expect(reported).toEqual([]);
    await fail();
    expect(source.setTiles).toHaveBeenCalledOnce();
    expect(reported).toEqual([false]);
  });

  it('keeps the engine and its stored tiles while it answers', async () => {
    const { engine, source, reported, fail } = setup(true);
    await fail();
    expect(engine.chartEngineDown).toBeFalsy();
    expect(source.setTiles).not.toHaveBeenCalled();
    expect(reported).toEqual([false]);
  });
});
