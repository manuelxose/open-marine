import { OSM_TILES } from '../../../data-access/chart/chart-engine-urls';
import { Injectable, NgZone, inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import {
  BehaviorSubject,
  auditTime,
  catchError,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  firstValueFrom,
  map,
  of,
  scan,
  shareReplay,
  skip,
  startWith,
  switchMap,
} from 'rxjs';
import { DatapointStoreService } from '../../../state/datapoints/datapoint-store.service';
import { AisStoreService } from '../../../state/ais/ais-store.service';
import { SignalKClientService } from '../../../data-access/signalk/signalk-client.service';
import {
  DEFAULT_CHART_SOURCE_ID,
  CHART_SOURCES,
  BATHYMETRY_CHART_SOURCE_ID,
  GEBCO_CHART_SOURCE_ID,
  IHM_WMS_CHART_SOURCE_ID,
  NAUTICAL_CHART_SOURCE_ID,
  NOAA_WMS_CHART_SOURCE_ID,
  NAUTICAL_RASTER_STYLE,
  buildIhmWmsStyle,
  buildEngineChartStyle,
  buildChartPackageStyle,
  bindChartEngineUrl,
  encCellsFor,
} from '../../../data-access/chart/chart-sources';
import type { PackageManifest } from '../../../data-access/chart/chart-remote-catalog.service';
import { ChartRemoteCatalogService } from '../../../data-access/chart/chart-remote-catalog.service';
import { APP_ENVIRONMENT } from '../../../core/config/app-environment.token';
import { PreferencesService } from '../../../core/preferences/preferences.service';
import { ChartCatalogService } from '../../../data-access/chart/chart-catalog.service';
import type { EngineChartSource } from '../../../data-access/chart/chart-engine-api.service';
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import { selectAwa, selectAws, selectCog, selectDepth, selectHeading, selectPosition, selectSog, selectTws, selectTwd, selectTrackPoints, type PositionValue } from '../../../state/datapoints/datapoint.selectors';
import type { DataPoint, TrackPoint } from '../../../core/models/datapoint.models';
import type { ChartCanvasVm, ChartControlsVm, ChartMapErrorVm, ChartRoutesPanelVm, ChartTopBarVm, ChartImportRequestVm, ChartFixState, ChartHudRow, ChartHudVm, ChartPosition, ChartWaypointListVm, MapOrientation } from '../types/chart-vm';
import { ChartSettingsService, type EncLayerConfig } from '../../../state/chart/chart-settings.service';
import { WaypointService } from './waypoint.service';
import { RouteService } from './route.service';
import type { MapWaypoint } from './waypoint.service';
import { legWeather, planRouteLegs, routeWeatherKey, type LegWeather } from './route-plan';
import { WeatherApiService } from '../../../data-access/weather/weather-api.service';
import { ChartEngineApiService, type EncRouteCheckResponse } from '../../../data-access/chart/chart-engine-api.service';
import { VesselProfileService } from '../../../state/vessel/vessel-profile.service';
import { encDisplaySettings, encOverzoom, type EncDisplaySettings } from '../../../data-access/chart/enc-style';
import type { ChartSourceConfig, MapLibreInitView, WindMapUpdate } from './maplibre-engine.service';
import type { RouteFeatureCollection, WaypointFeatureCollection, WaypointFeatureProperties } from '../types/chart-geojson';
import { DataQualityService } from '../../../shared/services/data-quality.service';
import { AlarmSettingsService } from '../../../state/alarms/alarm-settings.service';
import { formatCoordinate } from '../../../core/formatting/formatters';
import {
  bearingDistanceNm,
  crossTrackErrorNm,
  formatFixed,
  METERS_PER_NM,
  metersPerSecondToKnots,
  normalizeDegrees,
  projectDestination,
  toDegrees,
  vmgToWaypointKnots,
} from '../../../core/calculations/navigation';
import type { CpaLinesFeatureCollection } from '../types/chart-geojson';
import { PATHS } from '@omi/marine-data-contract';
import { AutopilotStoreService } from '../../../state/autopilot/autopilot-store.service';
import { TrackStoreService } from '../../../state/resources/track-store.service';
import { outsideZoneTicker } from '../../../shared/rxjs/outside-zone-ticker';
import { positiveOr, formatUtcClock, formatLocalClock, formatTtg, extractPosition, mapWaypoint, metersPerPixel } from './chart-facade-helpers';
import { buildAisTargetsGeoJson, buildCpaLinesGeoJson, buildAisTracksGeoJson, buildAisPredictionsGeoJson } from './chart-ais-geojson';
import { LanguageService } from '../../../core/services/language.service';

const DEFAULT_CENTER: ChartPosition = { lat: 42.2406, lon: -8.7207 };
const FIX_THRESHOLD_MS = 2000;
const STALE_THRESHOLD_MS = 5000;
const VECTOR_TIME_SECONDS = 120;
const DEFAULT_VECTOR_NM = 0.5;
// Minimum on-screen length (px) for direction vectors, so they stay visible when zoomed out.
const MIN_VECTOR_PIXELS = 40;
const MIN_VECTOR_SPEED_MPS = 1.028888; // 2 kn, matches the GPS stopped filter default.
const MIN_SPEED_FOR_ETA_KTS = 0.1;
const WIND_STALE_THRESHOLD_MS = 5_000;
const GUST_WINDOW_MS = 10_000;

const hiddenWind = (source: WindMapUpdate['source']): WindMapUpdate => ({
  coords: [] as [number, number][],
  visible: false,
  directionDeg: 0,
  speedMps: 0,
  gustMps: null,
  source,
});

/** Builds a wind vector update from a direction/speed, hiding it when the data is stale. */
const buildWindUpdate = (
  position: { latitude: number; longitude: number },
  directionDeg: number,
  speedMps: number,
  timestamp: number,
  source: WindMapUpdate['source'],
  gustMps: number | null,
  minScreenMeters = 0,
): WindMapUpdate => {
  if (timestamp <= 0 || Date.now() - timestamp > WIND_STALE_THRESHOLD_MS) {
    return { ...hiddenWind(source), directionDeg, speedMps };
  }
  const vectorMeters = Math.max(
    DEFAULT_VECTOR_NM * METERS_PER_NM,
    speedMps * VECTOR_TIME_SECONDS,
    minScreenMeters,
  );
  const destination = projectDestination(
    { lat: position.latitude, lon: position.longitude },
    directionDeg,
    vectorMeters,
  );
  return {
    coords: [
      [position.longitude, position.latitude],
      [destination.lon, destination.lat],
    ] as [number, number][],
    visible: true,
    directionDeg,
    speedMps,
    gustMps,
    source,
  };
};
const BUILT_IN_BASE_SOURCE_IDS = new Set([
  DEFAULT_CHART_SOURCE_ID,
  'satellite',
  NAUTICAL_CHART_SOURCE_ID,
  GEBCO_CHART_SOURCE_ID,
  NOAA_WMS_CHART_SOURCE_ID,
  IHM_WMS_CHART_SOURCE_ID,
]);
const ENGINE_REQUIRED_SOURCE_IDS = new Set([
  NAUTICAL_CHART_SOURCE_ID,
  GEBCO_CHART_SOURCE_ID,
  NOAA_WMS_CHART_SOURCE_ID,
  IHM_WMS_CHART_SOURCE_ID,
]);

const parseChartBounds = (value?: string): [number, number, number, number] | undefined => {
  if (!value) return undefined;
  const values = value.split(',').map(Number);
  return values.length === 4 && values.every(Number.isFinite)
    ? values as [number, number, number, number]
    : undefined;
};

const sourceProviderAvailable = (
  sourceId: string,
  diagnostics: {
    xyzProviders: Array<{ id: string; available: boolean }>;
    wmsProviders: Array<{ id: string; available: boolean }>;
  } | null,
): boolean => {
  if (!diagnostics) return true;
  const providerIds: Record<string, string[]> = {
    [NAUTICAL_CHART_SOURCE_ID]: ['openseamap'],
    [GEBCO_CHART_SOURCE_ID]: ['gebco'],
    [NOAA_WMS_CHART_SOURCE_ID]: ['noaa-wms'],
    [IHM_WMS_CHART_SOURCE_ID]: ['ihm-enc-wmts'],
    'emodnet-bathymetry': ['emodnet-bathymetry'],
  };
  const expected = providerIds[sourceId];
  if (!expected) return true;
  const providers = [...diagnostics.xyzProviders, ...diagnostics.wmsProviders]
    .filter((provider) => expected.includes(provider.id));
  return providers.length === 0 || providers.some((provider) => provider.available);
};

const DEFAULT_BASE_SOURCE: ChartSourceConfig = {
  id: DEFAULT_CHART_SOURCE_ID,
  style: {
    version: 8,
    sources: {
      'osm-raster': {
        type: 'raster',
        tiles: [OSM_TILES],
        tileSize: 256,
        maxzoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      },
    },
    layers: [
      {
        id: 'osm-raster',
        type: 'raster',
        source: 'osm-raster',
      },
    ],
  },
};

const SATELLITE_SOURCE: ChartSourceConfig = {
  id: 'satellite',
  style: {
    version: 8,
    sources: {
      satellite: {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        attribution: 'Esri, Maxar, Earthstar Geographics',
      },
    },
    layers: [
      {
        id: 'satellite',
        type: 'raster',
        source: 'satellite',
      },
    ],
  },
};

const hudRow = (labelKey: string, value: string, unit: string): ChartHudRow => ({
  labelKey,
  value,
  unit,
});

const EMPTY_HUD_ROWS: ChartHudRow[] = [
  hudRow('chart.hud.sog', '--', 'kn'),
  hudRow('chart.hud.cog', '--', 'deg'),
  hudRow('chart.hud.hdg', '--', 'deg'),
  hudRow('chart.hud.depth', '--', 'm'),
  hudRow('chart.hud.aws', '--', 'kn'),
  hudRow('chart.hud.awa', '--', 'deg'),
  hudRow('chart.hud.wp_brg', '--', 'deg'),
  hudRow('chart.hud.wp_dst', '--', 'nm'),
];

const EMPTY_TOP_BAR_VM: ChartTopBarVm = {
  sog: { value: null, formatted: '---', quality: 'missing' },
  cog: { value: null, formatted: '---', quality: 'missing' },
  hdg: { value: null, formatted: '---', quality: 'missing' },
  position: { lat: '--', lon: '--', quality: 'missing' },
  utcTime: '--:--:-- UTC',
  localTime: '--:--:--',
  signalKConnected: false,
  signalKQuality: 'offline',
  activeRoute: null,
};

const coerceNumber = (value: unknown): number | null => {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

const chartStyleHasVectorSource = (style: ChartSourceConfig['style']): boolean => {
  if (typeof style === 'string') return false;
  return Object.values(style.sources ?? {}).some((candidate) =>
    typeof candidate === 'object'
    && candidate !== null
    && 'type' in candidate
    && candidate.type === 'vector');
};

const fixStateLabel = (state: ChartFixState): string => {
  switch (state) {
    case 'fix':
      return 'dashboard.status.fix';
    case 'stale':
      return 'dashboard.status.stale';
    default:
      return 'dashboard.status.nofix';
  }
};

const routeKey = (waypoints: MapWaypoint[]): string => waypoints.map((wp) => `${wp.lat},${wp.lon}`).join(';');

/** The route check's legs, only when they answer the route as it is now. */
const legChecks = (
  waypoints: MapWaypoint[],
  safety: { key: string; response: EncRouteCheckResponse | null } | null,
): EncRouteCheckResponse['legs'] | null =>
  safety?.key === routeKey(waypoints) && safety.response?.coverage === 'available' ? safety.response.legs : null;

@Injectable({
  providedIn: 'root',
})
export class ChartFacadeService {
  private readonly language = inject(LanguageService);
  private readonly store = inject(DatapointStoreService);
  private readonly aisStore = inject(AisStoreService);
  private readonly signalKClient = inject(SignalKClientService);
  private readonly settingsService = inject(ChartSettingsService);
  private readonly alarmSettings = inject(AlarmSettingsService);
  private readonly qualityService = inject(DataQualityService);
  private readonly waypointService = inject(WaypointService);
  private readonly routeService = inject(RouteService);
  private readonly weatherApi = inject(WeatherApiService);
  private readonly engineApi = inject(ChartEngineApiService);
  private readonly vesselProfile = inject(VesselProfileService);
  private readonly autopilotStore = inject(AutopilotStoreService);
  private readonly chartCatalog = inject(ChartCatalogService);
  private readonly packageCatalog = inject(ChartRemoteCatalogService);
  private readonly trackStore = inject(TrackStoreService);
  private readonly environment = inject(APP_ENVIRONMENT);
  private readonly preferences = inject(PreferencesService);
  private readonly zone = inject(NgZone);
  private readonly _orientation$ = new BehaviorSubject<MapOrientation>('north-up');
  readonly orientation$ = this._orientation$.asObservable();
  // Live map zoom, fed by the engine. Drives the minimum on-screen length of
  // direction vectors so they stay visible when zoomed out (see vectorUpdate$).
  private readonly viewportZoom$ = new BehaviorSubject<number>(12);
  private readonly viewportCenter$ = new BehaviorSubject<[number, number] | null>(null);
  private readonly tick$ = outsideZoneTicker(this.zone, 1000, { emitInsideAngular: false }).pipe(
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly staleSweep$ = outsideZoneTicker(this.zone, 5000, {
    emitInsideAngular: false,
  }).pipe(shareReplay({ bufferSize: 1, refCount: true }));

  constructor() {
    // S-52 palette and sounding units follow the app theme and depth unit.
    this.preferences.prefs$.pipe(
      map((prefs) => `${prefs.theme}|${prefs.units.depth}`),
      distinctUntilChanged(),
      skip(1),
    ).subscribe(() => void this.refreshEncStyle());

    const selectedSource = this.preferences.snapshot.chart.mapSourceId;
    if (!selectedSource.startsWith('package:')) return;
    const packageId = selectedSource.slice('package:'.length);
    this.packageCatalog.listPackages().subscribe({
      next: (packages) => {
        const manifest = packages.find((candidate) => candidate.id === packageId);
        if (manifest) void this.selectChartPackage(manifest);
      },
      error: () => {
        this.recordMapError(this.language.translate('Saved package is unavailable: {name}', { name: packageId }), packageId);
      },
    });
  }

  toggleOrientation(): void {
    const current = this._orientation$.value;
    this._orientation$.next(current === 'north-up' ? 'course-up' : 'north-up');
  }

  /** Called by the chart page after each map move: zoom-aware overlays and the ENC overzoom check. */
  setViewportZoom(zoom: number, center?: [number, number]): void {
    if (center) this.viewportCenter$.next(center);
    if (Number.isFinite(zoom) && zoom !== this.viewportZoom$.value) {
      this.viewportZoom$.next(zoom);
    }
  }

  readonly aisTargetsGeoJson$ = combineLatest([
    toObservable(this.aisStore.targets),
    this.settingsService.settings$,
    this.staleSweep$,
  ]).pipe(
    auditTime(250),
    map(([targetsMap, settings]) => buildAisTargetsGeoJson(targetsMap, settings)),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly cpaLinesGeoJson$ = combineLatest([
    toObservable(this.aisStore.dangerousTargets),
    selectPosition(this.store),
    this.settingsService.settings$,
    this.staleSweep$,
  ]).pipe(
    map(([targets, ownPos, settings]) => buildCpaLinesGeoJson(targets, ownPos, settings)),
    startWith({ type: 'FeatureCollection', features: [] } as CpaLinesFeatureCollection),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly aisTracksGeoJson$ = combineLatest([
    toObservable(this.aisStore.targets),
    this.settingsService.settings$,
  ]).pipe(
    auditTime(500),
    map(([targetsMap, settings]) => buildAisTracksGeoJson(targetsMap, settings, (mmsi) => this.aisStore.getTrackPoints(mmsi))),
    startWith({ type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly aisPredictionsGeoJson$ = combineLatest([
    toObservable(this.aisStore.targets),
    this.settingsService.settings$,
  ]).pipe(
    auditTime(500),
    map(([targetsMap, settings]) => buildAisPredictionsGeoJson(targetsMap, settings)),
    startWith({ type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  private readonly position$ = selectPosition(this.store).pipe(
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly trackPoints$ = selectTrackPoints(this.store).pipe(
    startWith([] as TrackPoint[]),
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly sog$ = selectSog(this.store).pipe(
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly cog$ = selectCog(this.store).pipe(
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly heading$ = selectHeading(this.store).pipe(
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly depth$ = selectDepth(this.store).pipe(
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly aws$ = selectAws(this.store).pipe(
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly awa$ = selectAwa(this.store).pipe(
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly tws$ = selectTws(this.store).pipe(
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly twd$ = selectTwd(this.store).pipe(
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly awsHistory$ = this.store
    .observeHistory(PATHS.environment.wind.speedApparent)
    .pipe(startWith([]), shareReplay({ bufferSize: 1, refCount: true }));
  private readonly signalKConnected$ = this.signalKClient.connected$.pipe(
    startWith(false),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  private readonly positionValue$ = this.position$.pipe(
    map((point) => extractPosition(point)),
    startWith(null),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  // Track the LOCAL arrival time of each position update. Fix/staleness must be
  // measured against when we received the data, not the producer's timestamp:
  // the GPS/Pi clock can differ from the browser clock, and that skew would
  // otherwise flag a perfectly good fix as stale/no-fix ("SIN GPS").
  private readonly positionArrival$ = this.position$.pipe(
    map((point) => ({ point, arrivedAt: Date.now() })),
    startWith({ point: undefined as DataPoint<PositionValue> | undefined, arrivedAt: 0 }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  private readonly effectivePosition$ = combineLatest([
    this.positionValue$,
    this.settingsService.settings$,
  ]).pipe(
    map(([position, settings]) => {
      if (
        settings.fixedLocationMode &&
        typeof settings.fixedLocationLat === 'number' &&
        Number.isFinite(settings.fixedLocationLat) &&
        typeof settings.fixedLocationLon === 'number' &&
        Number.isFinite(settings.fixedLocationLon)
      ) {
        return {
          latitude: settings.fixedLocationLat,
          longitude: settings.fixedLocationLon,
        };
      }
      return position;
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  private readonly fixState$ = combineLatest([this.positionArrival$, this.tick$]).pipe(
    map(([{ point, arrivedAt }]) => {
      if (!point || !arrivedAt) {
        return 'no-fix' as ChartFixState;
      }
      const ageMs = Date.now() - arrivedAt;
      if (ageMs <= FIX_THRESHOLD_MS) {
        return 'fix';
      }
      if (ageMs <= STALE_THRESHOLD_MS) {
        return 'stale';
      }
      return 'no-fix';
    }),
    startWith('no-fix' as ChartFixState),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  private readonly hasFix$ = this.positionValue$.pipe(
    map((value) => !!value),
    startWith(false),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  private readonly center$ = combineLatest({
    position: this.effectivePosition$,
    settings: this.settingsService.settings$,
  }).pipe(
    scan((current, { position, settings }) => {
      if (settings.autoCenter) {
        return position ? { lat: position.latitude, lon: position.longitude } : DEFAULT_CENTER;
      }
      if (current) {
        return current;
      }
      return position ? { lat: position.latitude, lon: position.longitude } : DEFAULT_CENTER;
    }, DEFAULT_CENTER),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly mapCenter$ = this.center$.pipe(
    auditTime(200),
    map((center) => [center.lon, center.lat] as [number, number]),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  private readonly positionAgeSeconds$ = combineLatest([this.positionArrival$, this.tick$]).pipe(
    map(([{ point, arrivedAt }]) => {
      if (!point || !arrivedAt) {
        return null;
      }
      return Math.max(0, (Date.now() - arrivedAt) / 1000);
    }),
    startWith(null),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  private readonly waypointNav$ = combineLatest([
    this.effectivePosition$,
    this.waypointService.activeWaypoint$,
  ]).pipe(
    map(([position, waypoint]) => {
      if (!position || !waypoint) {
        return null;
      }

      return bearingDistanceNm(
        { lat: position.latitude, lon: position.longitude },
        { lat: waypoint.lat, lon: waypoint.lon },
      );
    }),
    startWith(null),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly initialView: MapLibreInitView = {
    center: [DEFAULT_CENTER.lon, DEFAULT_CENTER.lat],
    zoom: 12,
  };

  private readonly _baseSource$ = new BehaviorSubject<ChartSourceConfig>(
    this.buildStaticSource(this.preferences.snapshot.chart.mapSourceId) ?? DEFAULT_BASE_SOURCE,
  );
  readonly baseSource$ = this._baseSource$.asObservable();
  /** S-52 overscale indication for the active ENC chart: the cell under the map centre and its factor. */
  readonly encOverzoom$ = combineLatest([
    this.baseSource$,
    this.chartCatalog.charts$,
    this.viewportZoom$,
    this.viewportCenter$,
  ]).pipe(
    map(([source, charts, zoom, center]) => {
      const chart = charts.find((candidate) => candidate.id === source.id && candidate.kind === 'vector');
      return chart && center ? encOverzoom(encCellsFor(chart, charts), center, zoom) : null;
    }),
    distinctUntilChanged((a, b) => a?.cellId === b?.cellId && a?.factor === b?.factor),
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  readonly encLayerAvailability$ = this.baseSource$.pipe(
    map((source) => {
      const supportsSemanticLayers = chartStyleHasVectorSource(source.style);
      return {
        supported: supportsSemanticLayers,
        sourceId: source.id,
        message: supportsSemanticLayers
          ? 'Applied to the active vector ENC.'
          : source.id === IHM_WMS_CHART_SOURCE_ID
            ? 'IHM Spain ENC is RasterENC: its objects and depth colours are already baked into the image. Import an authorised S-57/S-63 ENC to control semantic layers.'
            : 'Semantic ENC layers require an imported S-57/S-63 or vector MBTiles chart.',
      };
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );
  private readonly _mapErrors$ = new BehaviorSubject<ChartMapErrorVm[]>([]);
  readonly mapErrors$ = this._mapErrors$.asObservable();

  private readonly chartSourceOptions$ = combineLatest({
    charts: this.chartCatalog.charts$,
    jobs: this.chartCatalog.jobs$,
    online: this.chartCatalog.online$,
    status: this.chartCatalog.status$,
    message: this.chartCatalog.message$,
    position: this.positionValue$,
    diagnostics: this.chartCatalog.diagnostics$,
  }).pipe(
    map(({ charts, jobs, online, status, message, position, diagnostics }) => ({
      online,
      status,
      message,
      jobs: jobs.map((job) => ({
        id: job.id,
        kind: job.kind,
        status: job.status,
        chartId: job.chartId,
        label: job.label,
        ...(job.error ? { error: job.error } : {}),
      })),
      baseSources: [
        ...CHART_SOURCES.filter((source) => BUILT_IN_BASE_SOURCE_IDS.has(source.id)).map(
          (source) => {
            const longitude = position?.longitude ?? DEFAULT_CENTER.lon;
            const latitude = position?.latitude ?? DEFAULT_CENTER.lat;
            const inCoverage = !source.bounds || (
              longitude >= source.bounds[0] &&
              latitude >= source.bounds[1] &&
              longitude <= source.bounds[2] &&
              latitude <= source.bounds[3]
            );
            const providerAvailable =
              (source.available ?? true) &&
              (!ENGINE_REQUIRED_SOURCE_IDS.has(source.id) || online) &&
              sourceProviderAvailable(source.id, diagnostics);
            const available = providerAvailable && inCoverage;
            return {
          id: source.id,
          label: source.label,
          kind: source.kind,
          ...(source.description ? { description: source.description } : {}),
          ...(source.bounds ? { bounds: source.bounds } : {}),
          available,
          availability: (available
            ? 'available'
            : !inCoverage ? 'out-of-coverage' : 'unavailable') as 'available' | 'unavailable' | 'out-of-coverage',
          ...(!inCoverage ? { reason: 'Current position is outside this regional source coverage.' } : {}),
          ...(!online && ENGINE_REQUIRED_SOURCE_IDS.has(source.id)
            ? { reason: 'Local chart engine is offline.' }
            : !sourceProviderAvailable(source.id, diagnostics)
              ? { reason: 'Provider is unavailable. Retry diagnostics later.' }
            : {}),
          local: false,
          offline: false,
          category: 'base' as const,
        };
          }),
        ...charts
          .filter((chart) => chart.id === 'emodnet-bathymetry')
          .map((chart) => ({
            id: chart.id,
            label: chart.label,
            kind: chart.kind,
            ...(chart.description ? { description: chart.description } : {}),
            ...(chart.attribution ? { attribution: chart.attribution } : {}),
            ...(chart.minZoom !== undefined ? { minZoom: chart.minZoom } : {}),
            ...(chart.maxZoom !== undefined ? { maxZoom: chart.maxZoom } : {}),
            available: chart.available && online && sourceProviderAvailable(chart.id, diagnostics),
            availability: (chart.available && online && sourceProviderAvailable(chart.id, diagnostics) ? 'available' : 'unavailable') as 'available' | 'unavailable',
            ...(!online
              ? { reason: 'Local chart engine is offline.' }
              : !sourceProviderAvailable(chart.id, diagnostics)
                ? { reason: 'Provider is unavailable. Retry diagnostics later.' }
                : {}),
            local: false,
            offline: false,
            category: 'base' as const,
          })),
      ],
      localSources: charts
        .filter((chart) => chart.id !== 'emodnet-bathymetry')
        .map((chart) => {
          const bounds = parseChartBounds(chart.metadata?.['bounds']);
          const minZoom = chart.minZoom ?? Number(chart.metadata?.['minzoom']);
          const maxZoom = chart.maxZoom ?? Number(chart.metadata?.['maxzoom']);
          return {
          id: chart.id,
          label: chart.label,
          kind: chart.kind,
          ...(chart.description ? { description: chart.description } : {}),
          ...(bounds ? { bounds } : {}),
          ...(Number.isFinite(minZoom) ? { minZoom } : {}),
          ...(Number.isFinite(maxZoom) ? { maxZoom } : {}),
          ...(chart.attribution ? { attribution: chart.attribution } : {}),
          available: chart.available && online,
          availability: (chart.available && online ? 'available' : 'unavailable') as 'available' | 'unavailable',
          ...(!chart.available
            ? { reason: chart.id === 'ria-vigo-bathymetry' ? 'Ría de Vigo package is incomplete or needs a legal import.' : 'Chart tiles are not registered.' }
            : !online ? { reason: 'Local chart engine is offline.' } : {}),
          local: true,
          offline: true,
          category: 'local' as const,
        };
        }),
    })),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly hudVm$ = combineLatest({
    fixState: this.fixState$,
    position: this.positionValue$,
    sog: this.sog$,
    cog: this.cog$,
    heading: this.heading$,
    depth: this.depth$,
    aws: this.aws$,
    awa: this.awa$,
    age: this.positionAgeSeconds$,
    waypoint: this.waypointNav$,
  }).pipe(
    map(({ fixState, position, sog, cog, heading, depth, aws, awa, age, waypoint }) => {
      const sogValue = coerceNumber(sog?.value);
      const cogValue = coerceNumber(cog?.value);
      const headingValue = coerceNumber(heading?.value);
      const depthValue = coerceNumber(depth?.value);
      const awsValue = coerceNumber(aws?.value);
      const awaValue = coerceNumber(awa?.value);

      const sogLabel = formatFixed(sogValue !== null ? metersPerSecondToKnots(sogValue) : null, 1);
      const cogLabel = formatFixed(
        cogValue !== null ? normalizeDegrees(toDegrees(cogValue)) : null,
        0,
      );
      const headingLabel = formatFixed(
        headingValue !== null ? normalizeDegrees(toDegrees(headingValue)) : null,
        0,
      );
      const depthLabel = formatFixed(depthValue, 1);
      const awsLabel = formatFixed(awsValue !== null ? metersPerSecondToKnots(awsValue) : null, 1);
      const awaLabel = formatFixed(
        awaValue !== null ? normalizeDegrees(toDegrees(awaValue)) : null,
        0,
      );
      // const ageLabelValue = formatFixed(age ?? null, 0);
      const waypointBearing = formatFixed(waypoint?.bearingDeg ?? null, 0);
      const waypointDistance = formatFixed(waypoint?.distanceNm ?? null, 2);

      const rows: ChartHudRow[] = [
        hudRow('chart.hud.sog', sogLabel, 'kn'),
        hudRow('chart.hud.cog', cogLabel, 'deg'),
        hudRow('chart.hud.hdg', headingLabel, 'deg'),
        hudRow('chart.hud.depth', depthLabel, 'm'),
        hudRow('chart.hud.aws', awsLabel, 'kn'),
        hudRow('chart.hud.awa', awaLabel, 'deg'),
        hudRow('chart.hud.wp_brg', waypointBearing, 'deg'),
        hudRow('chart.hud.wp_dst', waypointDistance, 'nm'),
      ];

      return {
        fixState,
        statusLabelKey: fixStateLabel(fixState),
        ageSeconds: age,
        latLabel: position ? formatFixed(position.latitude, 4) : '--',
        lonLabel: position ? formatFixed(position.longitude, 4) : '--',
        rows,
        canToggleAutopilot: true,
      } satisfies ChartHudVm;
    }),
    startWith({
      fixState: 'no-fix' as ChartFixState,
      statusLabelKey: fixStateLabel('no-fix'),
      ageSeconds: null,
      latLabel: '--',
      lonLabel: '--',
      rows: EMPTY_HUD_ROWS,
      canToggleAutopilot: true,
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly topBarVm$ = combineLatest({
    tick: this.tick$,
    positionPoint: this.position$,
    position: this.positionValue$,
    sog: this.sog$,
    cog: this.cog$,
    heading: this.heading$,
    waypoint: this.waypointNav$,
    activeWaypoint: this.waypointService.activeWaypoint$,
    activeLeg: this.routeService.activeLeg$,
    connected: this.signalKConnected$,
  }).pipe(
    map(
      ({
        positionPoint,
        position,
        sog,
        cog,
        heading,
        waypoint,
        activeWaypoint,
        activeLeg,
        connected,
      }) => {
        const now = new Date();
        const sogValue = coerceNumber(sog?.value);
        const cogValue = coerceNumber(cog?.value);
        const headingValue = coerceNumber(heading?.value);
        const sogKnots = sogValue !== null ? metersPerSecondToKnots(sogValue) : null;
        const cogDeg = cogValue !== null ? normalizeDegrees(toDegrees(cogValue)) : null;
        const headingDeg = headingValue !== null ? normalizeDegrees(toDegrees(headingValue)) : null;
        const positionQuality = this.qualityService.getQuality(positionPoint?.timestamp ?? null);
        const minSpeedForXteKnots = positiveOr(
          this.alarmSettings.snapshot.xteMinSpeedKnots,
          0.5,
        );
        const hasReliablePositionForXte = positionQuality === 'good' || positionQuality === 'warn';
        const hasNavigationMotion = sogKnots !== null && sogKnots >= minSpeedForXteKnots;

        // Compute XTE when we have an active leg and vessel position
        let xteNm = 0;
        if (activeLeg && position && hasReliablePositionForXte && hasNavigationMotion) {
          const xte = crossTrackErrorNm(
            { lat: activeLeg.from.lat, lon: activeLeg.from.lon },
            { lat: activeLeg.to.lat, lon: activeLeg.to.lon },
            { lat: position.latitude, lon: position.longitude },
          );
          xteNm = xte.xteNm;
        }

        const activeRoute =
          activeWaypoint && waypoint
            ? this.buildTopBarActiveRoute(
                activeWaypoint.name,
                waypoint.distanceNm,
                waypoint.bearingDeg,
                sogKnots,
                cogDeg,
                now,
                xteNm,
              )
            : null;

        const signalKQuality: ChartTopBarVm['signalKQuality'] = !connected
          ? 'offline'
          : positionQuality === 'stale' || positionQuality === 'missing'
            ? 'degraded'
            : 'online';

        return {
          sog: {
            value: sogKnots,
            formatted: formatFixed(sogKnots, 1),
            quality: this.qualityService.getQuality(sog?.timestamp ?? null),
          },
          cog: {
            value: cogDeg,
            formatted: formatFixed(cogDeg, 0),
            quality: this.qualityService.getQuality(cog?.timestamp ?? null),
          },
          hdg: {
            value: headingDeg,
            formatted: formatFixed(headingDeg, 0),
            quality: this.qualityService.getQuality(heading?.timestamp ?? null),
          },
          position: {
            lat: formatCoordinate(position?.latitude ?? null, 'lat'),
            lon: formatCoordinate(position?.longitude ?? null, 'lon'),
            quality: positionQuality,
          },
          utcTime: formatUtcClock(now),
          localTime: formatLocalClock(now),
          signalKConnected: connected,
          signalKQuality,
          activeRoute,
        } satisfies ChartTopBarVm;
      },
    ),
    startWith(EMPTY_TOP_BAR_VM),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly vesselUpdate$ = combineLatest({
    position: this.effectivePosition$,
    heading: this.heading$,
    cog: this.cog$,
    fixState: this.fixState$,
  }).pipe(
    // MapLibre already coalesces vessel/camera work into RAF. Keep this below
    // the 10 Hz IMU period so heading does not arrive one sample late.
    auditTime(40),
    map(({ position, heading, cog, fixState }) => {
      const headingRad = coerceNumber(heading?.value);
      const cogRad = coerceNumber(cog?.value);
      const rad = headingRad ?? cogRad ?? null;
      const rotationDeg = rad !== null ? normalizeDegrees(toDegrees(rad)) : null;
      const vesselPosition = position ?? {
        latitude: DEFAULT_CENTER.lat,
        longitude: DEFAULT_CENTER.lon,
      };

      return {
        lngLat: [vesselPosition.longitude, vesselPosition.latitude] as [number, number],
        rotationDeg,
        state: position ? fixState : ('no-fix' as ChartFixState),
      };
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly trackCoords$ = combineLatest({
    points: this.trackPoints$,
    settings: this.settingsService.settings$,
  }).pipe(
    auditTime(200),
    map(({ points, settings }) =>
      settings.showTrack ? points.map((point) => [point.lon, point.lat] as [number, number]) : [],
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly vectorUpdate$ = combineLatest({
    position: this.effectivePosition$,
    cog: this.cog$,
    sog: this.sog$,
    settings: this.settingsService.settings$,
    zoom: this.viewportZoom$,
  }).pipe(
    auditTime(200),
    map(({ position, cog, sog, settings, zoom }) => {
      if (!settings.showVector || !position) {
        return {
          coords: [] as [number, number][],
          visible: false,
          label: null,
          timeTicks: [] as { label: string; coords: [number, number] }[],
        };
      }

      const cogRad = coerceNumber(cog?.value);
      if (cogRad === null) {
        return { coords: [] as [number, number][], visible: false, label: null, timeTicks: [] };
      }

      const cogDeg = normalizeDegrees(toDegrees(cogRad));
      const sogMps = coerceNumber(sog?.value) ?? 0;
      if (sogMps < MIN_VECTOR_SPEED_MPS) {
        return { coords: [] as [number, number][], visible: false, label: null, timeTicks: [] };
      }

      const sogKnots = sogMps * 1.943844;
      const totalMinutes = settings.cogLineMinutes;
      const totalSeconds = Math.max(60, totalMinutes * 60);
      const minScreenMeters = MIN_VECTOR_PIXELS * metersPerPixel(position.latitude, zoom);
      const vectorMeters = Math.max(
        DEFAULT_VECTOR_NM * METERS_PER_NM,
        sogMps * totalSeconds,
        minScreenMeters,
      );
      const destination = projectDestination(
        { lat: position.latitude, lon: position.longitude },
        cogDeg,
        vectorMeters,
      );

      // Time-tick markers at 2, 6 min (and total if >= 10 min)
      const tickMinutes = [2, 6];
      if (totalMinutes >= 10) tickMinutes.push(totalMinutes);
      const timeTicks = tickMinutes
        .filter((min) => min < totalMinutes)
        .map((min) => {
          const tickMeters = sogMps * min * 60;
          const tickDest = projectDestination(
            { lat: position.latitude, lon: position.longitude },
            cogDeg,
            Math.max(tickMeters, DEFAULT_VECTOR_NM * METERS_PER_NM),
          );
          return {
            label: `${min}'`,
            coords: [tickDest.lon, tickDest.lat] as [number, number],
          };
        });

      return {
        coords: [
          [position.longitude, position.latitude],
          [destination.lon, destination.lat],
        ] as [number, number][],
        visible: true,
        label: { cogDeg, sogKnots },
        timeTicks,
      };
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly headingLineUpdate$ = combineLatest({
    position: this.effectivePosition$,
    heading: this.heading$,
    cog: this.cog$,
    sog: this.sog$,
    settings: this.settingsService.settings$,
    zoom: this.viewportZoom$,
  }).pipe(
    auditTime(200),
    map(({ position, heading, cog, sog, settings, zoom }) => {
      if (!settings.showHeadingLine || !position) {
        return {
          coords: [] as [number, number][],
          visible: false,
          headingDeg: null as number | null,
        };
      }

      const headingRad = coerceNumber(heading?.value) ?? coerceNumber(cog?.value);
      if (headingRad === null) {
        return { coords: [] as [number, number][], visible: false, headingDeg: null };
      }

      const headingDeg = normalizeDegrees(toDegrees(headingRad));
      const sogMps = coerceNumber(sog?.value) ?? 0;
      const vectorSeconds = Math.max(60, settings.headingLineMinutes * 60);
      const minScreenMeters = MIN_VECTOR_PIXELS * metersPerPixel(position.latitude, zoom);
      const vectorMeters = Math.max(
        DEFAULT_VECTOR_NM * METERS_PER_NM,
        sogMps * vectorSeconds,
        minScreenMeters,
      );
      const destination = projectDestination(
        { lat: position.latitude, lon: position.longitude },
        headingDeg,
        vectorMeters,
      );

      return {
        coords: [
          [position.longitude, position.latitude],
          [destination.lon, destination.lat],
        ] as [number, number][],
        visible: true,
        headingDeg,
      };
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  // Autopilot target heading vector: drawn (green, dashed) from the vessel along
  // the engaged target heading so the helmsman sees where the pilot is steering.
  private readonly autopilotState$ = this.store
    .observe<string>(PATHS.steering.autopilot.state)
    .pipe(shareReplay({ bufferSize: 1, refCount: true }));
  private readonly autopilotTargetHeading$ = this.store
    .observe<number>(PATHS.steering.autopilot.target.headingTrue)
    .pipe(shareReplay({ bufferSize: 1, refCount: true }));
  private readonly autopilotTargetWind$ = this.store
    .observe<number>(PATHS.steering.autopilot.target.windAngleApparent)
    .pipe(shareReplay({ bufferSize: 1, refCount: true }));

  readonly autopilotTargetUpdate$ = combineLatest({
    position: this.effectivePosition$,
    state: this.autopilotState$,
    targetHeading: this.autopilotTargetHeading$,
    targetWind: this.autopilotTargetWind$,
    heading: this.heading$,
    awa: this.awa$,
    sog: this.sog$,
    settings: this.settingsService.settings$,
  }).pipe(
    auditTime(200),
    map(({ position, state, targetHeading, targetWind, heading, awa, sog, settings }) => {
      const value = state?.value;
      const engaged = value === 'auto' || value === 'route' || value === 'wind';
      if (!engaged || !position) {
        return { coords: [] as [number, number][], visible: false };
      }

      // Heading the pilot is steering to. In wind mode the setpoint is an
      // apparent wind angle, so derive the heading that satisfies it from the
      // live heading + (target AWA − current AWA).
      let targetDeg: number | null = null;
      if (value === 'wind') {
        const headingRad = coerceNumber(heading?.value);
        const awaRad = coerceNumber(awa?.value);
        const targetAwaRad = coerceNumber(targetWind?.value);
        if (headingRad !== null && awaRad !== null && targetAwaRad !== null) {
          targetDeg = normalizeDegrees(toDegrees(headingRad) + toDegrees(targetAwaRad - awaRad));
        }
      } else {
        const targetRad = coerceNumber(targetHeading?.value);
        if (targetRad !== null) {
          targetDeg = normalizeDegrees(toDegrees(targetRad));
        }
      }

      if (targetDeg === null) {
        return { coords: [] as [number, number][], visible: false };
      }

      const sogMps = coerceNumber(sog?.value) ?? 0;
      const vectorSeconds = Math.max(60, settings.headingLineMinutes * 60);
      const vectorMeters = Math.max(DEFAULT_VECTOR_NM * METERS_PER_NM, sogMps * vectorSeconds);
      const destination = projectDestination(
        { lat: position.latitude, lon: position.longitude },
        targetDeg,
        vectorMeters,
      );

      return {
        coords: [
          [position.longitude, position.latitude],
          [destination.lon, destination.lat],
        ] as [number, number][],
        visible: true,
      };
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly benchRouteUpdate$ = combineLatest({
    waypoints: this.autopilotStore.routeWaypoints$,
    activeLeg: this.autopilotStore.routeActiveLeg$,
  }).pipe(
    auditTime(500),
    map(({ waypoints, activeLeg }) => {
      if (waypoints.length < 2) {
        return {
          line: { type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>,
          points: { type: 'FeatureCollection', features: [] } as FeatureCollection<Point>,
        };
      }

      const lineFeatures: Feature<LineString>[] = [];
      for (let i = 0; i < waypoints.length - 1; i++) {
        const from = waypoints[i]!;
        const to = waypoints[i + 1]!;
        const legIndex = i + 1;
        lineFeatures.push({
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [from.longitude, from.latitude],
              [to.longitude, to.latitude],
            ],
          },
          properties: {
            leg: legIndex,
            active: legIndex === activeLeg,
          },
        });
      }

      const pointFeatures: Feature<Point>[] = waypoints.map((wp, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [wp.longitude, wp.latitude] },
        properties: {
          label: i === 0 ? 'START' : `WP${i}`,
          index: i,
          active: i === activeLeg,
          completed: i < activeLeg,
        },
      }));

      return {
        line: {
          type: 'FeatureCollection',
          features: lineFeatures,
        } as FeatureCollection<LineString>,
        points: { type: 'FeatureCollection', features: pointFeatures } as FeatureCollection<Point>,
      };
    }),
    startWith({
      line: { type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>,
      points: { type: 'FeatureCollection', features: [] } as FeatureCollection<Point>,
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly laylinesUpdate$ = combineLatest({
    position: this.effectivePosition$,
    heading: this.heading$,
    cog: this.cog$,
    sog: this.sog$,
    settings: this.settingsService.settings$,
  }).pipe(
    auditTime(200),
    map(({ position, heading, cog, sog, settings }) => {
      if (!settings.showLaylines || !position) {
        return { lines: [] as [number, number][][], visible: false };
      }

      const headingRad = coerceNumber(heading?.value) ?? coerceNumber(cog?.value);
      if (headingRad === null) {
        return { lines: [] as [number, number][][], visible: false };
      }

      const baseDeg = normalizeDegrees(toDegrees(headingRad));
      const laylineAngle = settings.laylineAngleDeg;
      const sogMps = coerceNumber(sog?.value) ?? 0;
      const vectorSeconds = Math.max(60, settings.headingLineMinutes * 60);
      const vectorMeters = Math.max(DEFAULT_VECTOR_NM * METERS_PER_NM, sogMps * vectorSeconds);

      const starboard = projectDestination(
        { lat: position.latitude, lon: position.longitude },
        normalizeDegrees(baseDeg + laylineAngle),
        vectorMeters,
      );
      const port = projectDestination(
        { lat: position.latitude, lon: position.longitude },
        normalizeDegrees(baseDeg - laylineAngle),
        vectorMeters,
      );

      const origin = [position.longitude, position.latitude] as [number, number];
      const lines = [
        [origin, [starboard.lon, starboard.lat] as [number, number]],
        [origin, [port.lon, port.lat] as [number, number]],
      ] as [number, number][][];

      return {
        lines,
        visible: true,
      };
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  // True wind vector (TWD/TWS). Drawn from the vessel along the direction the wind blows FROM.
  readonly trueWindUpdate$ = combineLatest({
    tick: this.tick$,
    position: this.effectivePosition$,
    twd: this.twd$,
    tws: this.tws$,
    settings: this.settingsService.settings$,
    zoom: this.viewportZoom$,
  }).pipe(
    auditTime(200),
    map(({ position, twd, tws, settings, zoom }): WindMapUpdate => {
      const hidden = hiddenWind('true');
      if (!settings.showTrueWind || !position) return hidden;
      const twdRad = coerceNumber(twd?.value);
      if (twdRad === null) return hidden;
      const directionDeg = normalizeDegrees(toDegrees(twdRad));
      const speedMps = coerceNumber(tws?.value) ?? 0;
      const timestamp = Math.min(twd?.timestamp ?? 0, tws?.timestamp ?? 0);
      const minScreenMeters = MIN_VECTOR_PIXELS * metersPerPixel(position.latitude, zoom);
      return buildWindUpdate(position, directionDeg, speedMps, timestamp, 'true', null, minScreenMeters);
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  // Apparent wind vector (AWA/AWS), drawn relative to the bow (heading + AWA).
  readonly apparentWindUpdate$ = combineLatest({
    tick: this.tick$,
    position: this.effectivePosition$,
    heading: this.heading$,
    cog: this.cog$,
    awa: this.awa$,
    aws: this.aws$,
    awsHistory: this.awsHistory$,
    settings: this.settingsService.settings$,
    zoom: this.viewportZoom$,
  }).pipe(
    auditTime(200),
    map(({ position, heading, cog, awa, aws, awsHistory, settings, zoom }): WindMapUpdate => {
      const hidden = hiddenWind('apparent');
      if (!settings.showApparentWind || !position) return hidden;
      const headingRad = coerceNumber(heading?.value) ?? coerceNumber(cog?.value);
      const awaRad = coerceNumber(awa?.value);
      if (headingRad === null || awaRad === null) return hidden;
      const directionDeg = normalizeDegrees(toDegrees(headingRad + awaRad));
      const speedMps = coerceNumber(aws?.value) ?? 0;
      const timestamp = Math.min(
        heading?.timestamp ?? cog?.timestamp ?? 0,
        awa?.timestamp ?? 0,
        aws?.timestamp ?? 0,
      );
      const gustValues = awsHistory
        .filter((point) => Date.now() - point.timestamp <= GUST_WINDOW_MS)
        .map((point) => point.value);
      const gustMps = gustValues.length > 0 ? Math.max(...gustValues) : null;
      const minScreenMeters = MIN_VECTOR_PIXELS * metersPerPixel(position.latitude, zoom);
      return buildWindUpdate(position, directionDeg, speedMps, timestamp, 'apparent', gustMps, minScreenMeters);
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly waypointsGeoJson$ = combineLatest({
    waypoints: this.waypointService.waypoints$,
    activeId: this.waypointService.activeId$,
  }).pipe(
    map(
      ({ waypoints, activeId }) =>
        ({
          type: 'FeatureCollection',
          features: waypoints.map((waypoint) => ({
            type: 'Feature',
            geometry: {
              type: 'Point',
              coordinates: [waypoint.lon, waypoint.lat],
            },
            properties: {
              id: waypoint.id,
              name: waypoint.name,
              active: waypoint.id === activeId,
            } satisfies WaypointFeatureProperties,
          })),
        }) satisfies WaypointFeatureCollection,
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /**
   * ENC check of every planned leg (advisory), rerun when the route, the safety depth or the draft
   * changes. `key` ties the answer to the route it was asked for, so a moved waypoint never shows
   * the previous route's verdict.
   */
  readonly routeSafety$ = combineLatest([
    this.routeService.orderedWaypoints$,
    this.settingsService.settings$.pipe(map((settings) => settings.safetyDepth), distinctUntilChanged()),
    this.vesselProfile.profile$.pipe(map((profile) => profile.draft), distinctUntilChanged()),
  ]).pipe(
    debounceTime(400),
    switchMap(([waypoints, safetyDepthM, draftM]) =>
      waypoints.length < 2
        ? of(null)
        : this.engineApi.checkEncRoute({
            chartIds: [],
            waypoints: waypoints.map((wp) => ({ latitude: wp.lat, longitude: wp.lon })),
            draftM: Number.isFinite(draftM) ? Math.max(0, draftM) : 0,
            underKeelClearanceM: 0,
            safetyDepthM,
            corridorWidthM: 100,
          }).pipe(
            map((response) => ({ key: routeKey(waypoints), response })),
            catchError(() => of({ key: routeKey(waypoints), response: null })),
          )),
    startWith(null),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly routeGeoJson$ = combineLatest([this.routeService.orderedWaypoints$, this.routeSafety$]).pipe(
    map(([waypoints, safety]) => {
      const legs = legChecks(waypoints, safety);
      const features: RouteFeatureCollection['features'] = [];
      waypoints.slice(1).forEach((to, index) => {
        const from = waypoints[index]!;
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[from.lon, from.lat], [to.lon, to.lat]] },
          properties: { index, unsafe: legs?.[index]?.unsafe ?? false },
        });
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [(from.lon + to.lon) / 2, (from.lat + to.lat) / 2] },
          properties: { afterId: from.id },
        });
      });
      return { type: 'FeatureCollection', features } satisfies RouteFeatureCollection;
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly savedTracksGeoJson$ = combineLatest([
    this.trackStore.tracks$,
    this.settingsService.settings$,
  ]).pipe(
    map(([tracks, settings]) => {
      if (!settings.showSavedTracks) {
        return { type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>;
      }
      const features: Feature<LineString>[] = [];
      for (const track of tracks) {
        const geom = (track.feature as { geometry?: { type?: string; coordinates?: unknown } } | undefined)?.geometry;
        if (!geom) continue;
        if (geom.type === 'LineString' && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
          features.push({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: geom.coordinates as [number, number][] },
            properties: { id: track.id, name: track.name || 'Track' },
          });
        }
        if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
          for (const line of geom.coordinates as [number, number][][]) {
            if (Array.isArray(line) && line.length >= 2) {
              features.push({
                type: 'Feature',
                geometry: { type: 'LineString', coordinates: line },
                properties: { id: track.id, name: track.name || 'Track' },
              });
            }
          }
        }
      }
      return { type: 'FeatureCollection', features } as FeatureCollection<LineString>;
    }),
    startWith({ type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly canvasVm$ = combineLatest({
    fixState: this.fixState$,
    hasFix: this.hasFix$,
    center: this.center$,
  }).pipe(
    map(
      ({ fixState, hasFix, center }) =>
        ({
          fixState,
          hasFix,
          center,
          statusLabelKey: fixStateLabel(fixState),
          centerLabel: `${formatFixed(center.lat, 4)}, ${formatFixed(center.lon, 4)}`,
        }) satisfies ChartCanvasVm,
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly controlsVm$ = combineLatest({
    settings: this.settingsService.settings$,
    canCenter: this.hasFix$,
    source: this.baseSource$,
    chartCatalog: this.chartSourceOptions$,
    mapErrors: this.mapErrors$,
  }).pipe(
    map(
      ({ settings, canCenter, source, chartCatalog, mapErrors }) =>
        ({
          autoCenter: settings.autoCenter,
          showTrack: settings.showTrack,
          showVector: settings.showVector,
          showTrueWind: settings.showTrueWind,
          showRangeRings: settings.showRangeRings,
          showOpenSeaMap: settings.showOpenSeaMap,
          showAisTracks: settings.showAisTracks,
          rangeRingIntervals: settings.rangeRingIntervals,
          canCenter,
          sourceId: source.id,
          showAisTargets: settings.showAisTargets,
          showAisLabels: settings.showAisLabels,
          showCpaLines: settings.showCpaLines,
          chartEngineOnline: chartCatalog.online,
          chartEngineStatus: chartCatalog.status,
          chartEngineMessage: chartCatalog.message,
          chartSources: [...chartCatalog.baseSources, ...chartCatalog.localSources],
          baseChartSources: chartCatalog.baseSources,
          localChartSources: chartCatalog.localSources,
          chartJobs: chartCatalog.jobs,
          mapErrors,
        }) satisfies ChartControlsVm,
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly rangeRingsUpdate$ = combineLatest({
    position: this.effectivePosition$,
    settings: this.settingsService.settings$,
  }).pipe(
    auditTime(200),
    map(({ position, settings }) => {
      if (!settings.showRangeRings || !position) {
        return { center: null, intervals: [] as number[] };
      }
      return {
        center: [position.longitude, position.latitude] as [number, number],
        intervals: settings.rangeRingIntervals,
      };
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly bearingLineUpdate$ = combineLatest({
    position: this.effectivePosition$,
    activeWaypoint: this.waypointService.activeWaypoint$,
  }).pipe(
    auditTime(200),
    map(({ position, activeWaypoint }) => {
      if (!position || !activeWaypoint) {
        return { coords: [] as [number, number][], visible: false };
      }

      return {
        coords: [
          [position.longitude, position.latitude],
          [activeWaypoint.lon, activeWaypoint.lat],
        ] as [number, number][],
        visible: true,
      };
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly waypointListVm$ = combineLatest({
    route: this.routeService.orderedWaypoints$,
    waypoints: this.waypointService.waypoints$,
    activeId: this.waypointService.activeId$,
  }).pipe(
    map(({ route, waypoints, activeId }) => {
      const inRoute = new Set(route.map((waypoint) => waypoint.id));
      return {
        // The route in order, then the rest.
        waypoints: [...route, ...waypoints.filter((waypoint) => !inRoute.has(waypoint.id))]
          .map((waypoint) => ({ ...mapWaypoint(waypoint), inRoute: inRoute.has(waypoint.id) })),
        activeId,
      } satisfies ChartWaypointListVm;
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  private readonly sogKnots$ = this.sog$.pipe(
    map((sog) => {
      const value = coerceNumber(sog?.value);
      return value !== null ? metersPerSecondToKnots(value) : null;
    }),
  );

  /** Wind and waves at the middle of each leg, at the time it is sailed. */
  private readonly routeWeather$ = combineLatest([
    this.tick$,
    this.routeService.orderedWaypoints$,
    this.sogKnots$,
    this.routeService.plan$,
  ]).pipe(
    map(([, waypoints, sogKnots, plan]) => {
      const legs = planRouteLegs(waypoints, sogKnots, plan, Date.now()).legs;
      return { waypoints, legs, key: routeWeatherKey(waypoints, legs) };
    }),
    distinctUntilChanged((a, b) => a.key === b.key),
    debounceTime(800),
    switchMap(({ waypoints, legs }) => {
      // shortcut: the engine samples at most 40 points per request; legs past 40 show no weather.
      const points = legs.slice(0, 40).map((leg) => ({ latitude: leg.mid.lat, longitude: leg.mid.lon, time: new Date(leg.midMs).toISOString() }));
      return points.length === 0
        ? of(null)
        : this.weatherApi.routeWeather(points).pipe(
            map((samples) => ({ key: routeKey(waypoints), weather: samples.map(legWeather) as Array<LegWeather | undefined> })),
            catchError(() => of(null)),
          );
    }),
    startWith(null),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly routesPanelVm$ = combineLatest({
    tick: this.tick$,
    waypoints: this.routeService.orderedWaypoints$,
    activeId: this.waypointService.activeId$,
    sogKnots: this.sogKnots$,
    plan: this.routeService.plan$,
    safety: this.routeSafety$,
    weather: this.routeWeather$,
  }).pipe(
    map(({ waypoints, activeId, sogKnots, plan, safety, weather }) => {
      const checks = legChecks(waypoints, safety);
      if (waypoints.length < 2) {
        return { routes: [] } satisfies ChartRoutesPanelVm;
      }

      const planned = planRouteLegs(waypoints, sogKnots, plan, Date.now());
      const legWeathers = weather?.key === routeKey(waypoints) ? weather.weather : null;
      const totalDistanceNm = planned.legs.reduce((sum, leg) => sum + leg.distanceNm, 0);
      const legs = planned.legs.map((leg, index) => {
        const check = checks?.[index];
        return {
          from: waypoints[index]!.name,
          to: waypoints[index + 1]!.name,
          bearingDeg: leg.bearingDeg,
          distanceNm: leg.distanceNm,
          eta: formatUtcClock(new Date(leg.etaMs)).replace(' UTC', ''),
          encStatus: !check ? null : check.unsafe ? 'unsafe' : check.truncated ? 'incomplete' : 'safe',
          minDepthM: check?.minDepthM ?? null,
          weather: legWeathers?.[index] ?? null,
        } as const;
      });

      const route: ChartRoutesPanelVm['routes'][number] = {
        id: 'current-route',
        name: this.language.translate('Current route'),
        waypointCount: waypoints.length,
        totalDistanceNm,
        isActive: activeId !== null,
        estimatedDuration: formatTtg(totalDistanceNm / planned.speedKnots),
        speedKnots: planned.speedKnots,
        usingSog: planned.usingSog,
        departure: plan.departure,
        encCheck: safety?.key !== routeKey(waypoints)
          ? 'pending'
          : safety.response?.coverage === 'available' ? 'done' : 'unavailable',
        safetyDepthM: checks ? (safety?.response?.safetyDepthM ?? null) : null,
        legs,
      };

      return {
        routes: [route],
      } satisfies ChartRoutesPanelVm;
    }),
    startWith({ routes: [] } satisfies ChartRoutesPanelVm),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  toggleAutoCenter(): void {
    this.settingsService.toggleAutoCenter();
  }

  toggleTrack(): void {
    this.settingsService.toggleTrack();
  }

  toggleVector(): void {
    this.settingsService.toggleVector();
  }

  toggleTrueWind(): void {
    this.settingsService.toggleTrueWind();
  }

  toggleRangeRings(): void {
    this.settingsService.toggleRangeRings();
  }

  toggleOpenSeaMap(): void {
    this.settingsService.toggleOpenSeaMap();
  }

  toggleAisTracks(): void {
    this.settingsService.toggleVesselTrails();
  }

  toggleAisTargets(): void {
    this.settingsService.toggleAisTargets();
  }

  toggleAisLabels(): void {
    this.settingsService.toggleAisLabels();
  }

  toggleCpaLines(): void {
    this.settingsService.toggleCpaLines();
  }

  readonly openSeaMapVisible$ = this.settingsService.settings$.pipe(map((s) => s.showOpenSeaMap));

  readonly weatherTemperatureVisible$ = this.settingsService.settings$.pipe(
    map((s) => s.showTemperature),
  );

  readonly weatherAirTemperatureVisible$ = this.settingsService.settings$.pipe(
    map((s) => s.showAirTemperature),
  );

  readonly weatherWindVisible$ = this.settingsService.settings$.pipe(map((s) => s.showWindSpeed));

  readonly weatherPrecipitationVisible$ = this.settingsService.settings$.pipe(
    map((s) => s.showPrecipitation),
  );

  readonly weatherCloudsVisible$ = this.settingsService.settings$.pipe(map((s) => s.showClouds));

  readonly weatherPressureVisible$ = this.settingsService.settings$.pipe(
    map((s) => s.showPressure),
  );

  readonly weatherWavesVisible$ = this.settingsService.settings$.pipe(map((s) => s.showWaves));
  readonly environmentCurrentsVisible$ = this.settingsService.settings$.pipe(map((s) => s.showCurrents));
  readonly environmentTime$ = this.settingsService.settings$.pipe(map((s) => s.environmentTime));
  readonly weatherBounds$ = this.settingsService.settings$.pipe(map((s) => s.weatherBounds));

  readonly weatherOpacity$ = this.settingsService.settings$.pipe(map((s) => s.weatherOpacity));

  setWeatherBounds(bounds: import('../../../state/chart/chart-settings.service').WeatherBounds): void {
    this.settingsService.setWeatherBounds(bounds);
  }

  readonly showAisTargets$ = this.settingsService.settings$.pipe(map((s) => s.showAisTargets));

  readonly showAisLabels$ = this.settingsService.settings$.pipe(map((s) => s.showAisLabels));

  readonly showCpaLines$ = this.settingsService.settings$.pipe(map((s) => s.showCpaLines));

  readonly showAisTracks$ = this.settingsService.settings$.pipe(map((s) => s.showAisTracks));

  readonly ownVesselIconScale$ = this.settingsService.settings$.pipe(
    map((s) => s.ownVesselIconScale),
  );

  readonly aisTargetIconScale$ = this.settingsService.settings$.pipe(
    map((s) => s.aisTargetIconScale),
  );

  readonly windTrackMinZoom$ = this.settingsService.settings$.pipe(map((s) => s.windTrackMinZoom));

  readonly rangeRingsMinZoom$ = this.settingsService.settings$.pipe(
    map((s) => s.rangeRingsMinZoom),
  );

  readonly vesselTypeColors$ = this.settingsService.settings$.pipe(
    map((s) => s.vesselTypeColors),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  setRangeRingIntervals(intervals: number[]): void {
    this.settingsService.setRangeRingIntervals(intervals);
  }

  setSafetyDepth(depth: number): void {
    this.settingsService.setSafetyDepth(depth);
    void this.refreshEncStyle();
  }

  setDepthContours(partial: { shallowContour?: number; safetyDepth?: number; deepContour?: number }): void {
    this.settingsService.setDepthContours(partial);
    void this.refreshEncStyle();
  }

  private encDisplay(): EncDisplaySettings {
    return encDisplaySettings(this.settingsService.snapshot, this.preferences.snapshot);
  }

  updateEncLayers(partial: Partial<EncLayerConfig>): void {
    this.settingsService.updateEncLayers(partial);
    void this.refreshEncStyle();
  }

  async selectChartSource(sourceId: string): Promise<void> {
    const builtIn = this.buildStaticSource(sourceId);
    if (builtIn) {
      this._baseSource$.next(builtIn);
      this.preferences.setMapSourceId(sourceId);
      return;
    }

    const charts = await firstValueFrom(this.chartCatalog.charts$);
    const chart = charts.find((candidate) => candidate.id === sourceId && candidate.available);
    if (!chart) {
      this.recordMapError(this.language.translate('Chart source is not available: {source}', { source: sourceId }), sourceId);
      this._baseSource$.next(DEFAULT_BASE_SOURCE);
      this.preferences.setMapSourceId(DEFAULT_CHART_SOURCE_ID);
      return;
    }

    this._baseSource$.next(this.buildEngineSource(chart, charts));
    this.preferences.setMapSourceId(sourceId);
  }

  async selectChartPackage(manifest: PackageManifest): Promise<void> {
    const charts = await firstValueFrom(this.chartCatalog.charts$);
    const hasReadyChart = manifest.layers.some((layer) =>
      layer.state === 'ready'
      && layer.chartId
      && charts.some((chart) => chart.id === layer.chartId && chart.available),
    );
    if (!hasReadyChart) {
      this.recordMapError(this.language.translate('Package has no installed renderable layers: {name}', { name: manifest.name }), manifest.id);
      return;
    }
    this._baseSource$.next({
      id: `package:${manifest.id}`,
      style: buildChartPackageStyle(manifest, charts, this.encDisplay()),
    });
    this.preferences.setMapSourceId(`package:${manifest.id}`);
  }

  async selectNextAvailableChartSource(): Promise<void> {
    const catalog = await firstValueFrom(this.chartSourceOptions$);
    const available = [...catalog.baseSources, ...catalog.localSources]
      .filter((source) => source.available)
      .filter((source, index, sources) =>
        sources.findIndex((candidate) => candidate.id === source.id) === index,
      );
    if (available.length < 2) {
      return;
    }
    const currentIndex = available.findIndex((source) => source.id === this._baseSource$.value.id);
    const next = available[(currentIndex + 1 + available.length) % available.length];
    if (next) {
      await this.selectChartSource(next.id);
    }
  }

  importChart(request: ChartImportRequestVm): void {
    this.chartCatalog.importChart({
      kind: request.kind,
      file: request.file,
      id: request.id,
      label: request.label,
      ...(request.chartKind ? { chartKind: request.chartKind } : {}),
    });
  }

  deleteChart(chartId: string): void {
    this.chartCatalog.deleteChart(chartId);
  }

  refreshChartCatalog(): void {
    this.chartCatalog.refresh();
  }

  recordMapError(message: string, sourceId?: string): void {
    const error: ChartMapErrorVm = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      message,
      ...(sourceId ? { sourceId } : {}),
      timestamp: Date.now(),
    };
    this._mapErrors$.next([error, ...this._mapErrors$.value].slice(0, 5));
  }

  fallbackToDefaultSource(reason: string): void {
    if (this._baseSource$.value.id === DEFAULT_CHART_SOURCE_ID) return;
    this.recordMapError(this.language.translate('Falling back to OpenStreetMap: {reason}', { reason: this.language.translate(reason) }), this._baseSource$.value.id);
    this._baseSource$.next(DEFAULT_BASE_SOURCE);
    this.preferences.setMapSourceId(DEFAULT_CHART_SOURCE_ID);
  }

  async refreshEncStyle(): Promise<void> {
    const activeSource = this._baseSource$.value;
    const sourceId = activeSource.id;
    const supportsSemanticLayers = chartStyleHasVectorSource(activeSource.style);
    if (!supportsSemanticLayers) return;

    if (sourceId.startsWith('package:')) {
      const packageId = sourceId.slice('package:'.length);
      const [packages, charts] = await Promise.all([
        firstValueFrom(this.packageCatalog.listPackages()),
        firstValueFrom(this.chartCatalog.charts$),
      ]);
      const manifest = packages.find((candidate) => candidate.id === packageId);
      if (!manifest || this._baseSource$.value.id !== sourceId) return;
      this._baseSource$.next({
        id: sourceId,
        style: buildChartPackageStyle(manifest, charts, this.encDisplay()),
      });
      return;
    }

    const charts = await firstValueFrom(this.chartCatalog.charts$);
    const chart = charts.find((candidate) => candidate.id === sourceId && candidate.kind === 'vector');
    if (!chart || this._baseSource$.value.id !== sourceId) return;
    this._baseSource$.next(this.buildEngineSource(chart, charts));
  }

  centerOnVessel(): void {
    this.centerOnBoat();
  }

  centerOnBoat(): void {
    this.settingsService.enableAutoCenter();
  }

  addWaypointAt(lngLat: [number, number]): void {
    const [lon, lat] = lngLat;
    this.routeService.appendWaypoint(lat, lon);
  }

  async addWaypointAtCenter(): Promise<void> {
    const center = await firstValueFrom(this.center$);
    this.routeService.appendWaypoint(center.lat, center.lon);
  }

  /** A waypoint dragged on the chart, or a leg midpoint dropped to insert one. */
  dropWaypoint(drop: { waypointId?: string; afterId?: string; lat: number; lon: number }): void {
    if (drop.waypointId) {
      this.waypointService.moveWaypoint(drop.waypointId, drop.lat, drop.lon);
    } else if (drop.afterId) {
      this.routeService.insertWaypointAfter(drop.afterId, drop.lat, drop.lon);
    }
  }

  selectWaypoint(id: string): void {
    this.waypointService.toggleActive(id);
  }

  renameWaypoint(id: string, name: string): void {
    this.waypointService.renameWaypoint(id, name);
  }

  deleteWaypoint(id: string): void {
    this.waypointService.deleteWaypoint(id);
  }

  clearActiveWaypoint(): void {
    this.waypointService.clearActive();
  }

  private buildTopBarActiveRoute(
    waypointName: string,
    distanceNm: number,
    bearingDeg: number,
    sogKnots: number | null,
    cogDeg: number | null,
    now: Date,
    xteNm: number = 0,
  ): NonNullable<ChartTopBarVm['activeRoute']> {
    const hoursToGo =
      sogKnots !== null && sogKnots > MIN_SPEED_FOR_ETA_KTS ? distanceNm / sogKnots : null;
    const etaDate = hoursToGo !== null ? new Date(now.getTime() + hoursToGo * 3600_000) : null;

    const vmgKnots =
      sogKnots !== null && cogDeg !== null
        ? vmgToWaypointKnots(sogKnots, cogDeg, bearingDeg)
        : null;

    return {
      name: this.language.translate('Direct To'),
      nextWaypointName: waypointName,
      dtwNm: distanceNm,
      btwDeg: bearingDeg,
      xteNm,
      vmgKnots,
      eta: etaDate ? formatUtcClock(etaDate).replace(' UTC', '') : '--',
      ttg: formatTtg(hoursToGo),
    };
  }

  private buildStaticSource(sourceId: string): ChartSourceConfig | null {
    if (sourceId === DEFAULT_CHART_SOURCE_ID) {
      return DEFAULT_BASE_SOURCE;
    }
    if (sourceId === 'satellite') {
      return SATELLITE_SOURCE;
    }
    if (sourceId === NAUTICAL_CHART_SOURCE_ID) {
      return {
        id: NAUTICAL_CHART_SOURCE_ID,
        style: bindChartEngineUrl(NAUTICAL_RASTER_STYLE, this.environment.chartEngineApiUrl),
      };
    }
    if (sourceId === GEBCO_CHART_SOURCE_ID) {
      const source = CHART_SOURCES.find((s) => s.id === GEBCO_CHART_SOURCE_ID);
      return source?.style
        ? { id: source.id, style: bindChartEngineUrl(source.style, this.environment.chartEngineApiUrl) }
        : null;
    }
    if (sourceId === NOAA_WMS_CHART_SOURCE_ID) {
      const source = CHART_SOURCES.find((s) => s.id === NOAA_WMS_CHART_SOURCE_ID);
      return source?.style
        ? { id: source.id, style: bindChartEngineUrl(source.style, this.environment.chartEngineApiUrl) }
        : null;
    }
    if (sourceId === IHM_WMS_CHART_SOURCE_ID) {
      return {
        id: IHM_WMS_CHART_SOURCE_ID,
        style: buildIhmWmsStyle(this.environment.chartEngineApiUrl),
      };
    }
    if (sourceId === BATHYMETRY_CHART_SOURCE_ID) {
      const source = CHART_SOURCES.find((s) => s.id === BATHYMETRY_CHART_SOURCE_ID);
      return source?.style
        ? { id: source.id, style: bindChartEngineUrl(source.style, this.environment.chartEngineApiUrl) }
        : null;
    }
    const source = CHART_SOURCES.find(
      (candidate) => candidate.id === sourceId && BUILT_IN_BASE_SOURCE_IDS.has(candidate.id),
    );
    return source?.style
      ? { id: source.id, style: bindChartEngineUrl(source.style, this.environment.chartEngineApiUrl) }
      : null;
  }

  private buildEngineSource(chart: EngineChartSource, charts: EngineChartSource[]): ChartSourceConfig {
    return { id: chart.id, style: buildEngineChartStyle(chart, this.encDisplay(), charts) };
  }
}
