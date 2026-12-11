import { WeatherRoutingService } from './services/weather-routing.service';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  NgZone,
  ViewChild,
  inject,
  signal,
  computed,
  effect,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { CommonModule } from '@angular/common';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, combineLatest, debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import { EnvironmentApiService } from '../../data-access/chart/environment-api.service';
import { WeatherApiService } from '../../data-access/weather/weather-api.service';
import { EnvironmentTimelineComponent } from './components/environment-timeline/environment-timeline.component';
// Services
import { ChartFacadeService } from './services/chart-facade.service';
import { ChartFullscreenService } from './services/chart-fullscreen.service';
import { AnchorWatchService } from '../../state/alarms/anchor-watch.service';
import { MeasurementService } from './services/measurement.service';
import { GpxExportService } from './services/gpx-export.service';
import { ResourcesFacadeService } from '../resources/resources-facade.service';
import { ActiveCourseComponent } from '../resources/components/active-course/active-course.component';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import { AisStoreService } from '../../state/ais/ais-store.service';
import { PlaybackStoreService } from '../../state/playback/playback-store.service';
import { MapLibreEngineService } from './services/maplibre-engine.service';
import {
  createCoalescedMapEffect,
  createCoalescedConfigEffect,
} from './services/coalesced-map-effects';
import {
  ChartSettingsService,
  DEFAULT_VESSEL_TYPE_COLORS,
  weatherAreaGeometry,
} from '../../state/chart/chart-settings.service';

// Components
import { ChartCanvasComponent } from './components/chart-canvas/chart-canvas.component';
import { MapControlsComponent } from './components/map-controls/map-controls.component';

import { LeftPanelComponent } from './components/left-panel/left-panel.component';
import {
  ChartManagerComponent,
  type ManagerSection,
} from './components/chart-manager/chart-manager.component';
import type { AreaSelectionMode } from './components/chart-source-catalog/chart-source-catalog.component';
import type { AreaGeometry, ChartDownloadRequest } from '../../data-access/chart/chart-remote-catalog.service';
import { APP_ENVIRONMENT } from '../../core/config/app-environment.token';
import { ChartTopBarComponent } from './components/chart-top-bar/chart-top-bar.component';
import { AisTargetDetailsComponent } from '../ais/components/ais-target-details/ais-target-details.component';
import { PlaybackBarComponent } from '../playback/components/playback-bar/playback-bar.component';
import { InstrumentsDrawerComponent } from '../instruments/components/instruments-drawer/instruments-drawer.component';
import { ChartLegendComponent } from '../chart-legend/chart-legend.component';
import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import { AppBadgeComponent } from '../../shared/components/app-badge/app-badge.component';
import { AutopilotChartControlComponent } from '../autopilot/components/autopilot-chart-control/autopilot-chart-control.component';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { SimulationRunBannerComponent } from '../diagnostics/components/simulation-run-banner/simulation-run-banner.component';
import { MeteoWidgetComponent } from '../instruments/widgets/meteo-widget/meteo-widget.component';

// Utils & Types
import {
  selectSog,
  selectCog,
  selectDepth,
  selectPosition,
  selectHeading,
  selectAws,
  selectAwa,
} from '../../state/datapoints/datapoint.selectors';
import { toDegrees } from '../../core/calculations/navigation';
import { PreferencesService } from '../../core/preferences/preferences.service';
import { sortAisTargets, type AisSortBy } from '../ais/sort-ais-targets';
import { siToDisplayUnits } from '../../core/formatting/si-units';
import { ChartImportRequestVm, ChartLeftPanelTab, ChartSourceOptionVm, MapOrientation } from './types/chart-vm';
import { FeatureCollection, LineString, Point } from 'geojson';
import { RouteFeatureCollection, WaypointFeatureCollection } from './types/chart-geojson';
import {
  PLAYBACK_POSITION_LAT_PATH,
  PLAYBACK_POSITION_LON_PATH,
  PlaybackState,
} from '../../state/playback/playback.models';
import {
  DEFAULT_CHART_SOURCE_ID,
  IHM_WMS_CHART_SOURCE_ID,
} from '../../data-access/chart/chart-sources';
import { EncDepthAheadService } from '../alarms/services/enc-depth-ahead.service';
import { ChartEngineApiService } from '../../data-access/chart/chart-engine-api.service';
import { AlarmStoreService } from '../../state/alarms/alarm-store.service';
import { LanguageService } from '../../core/services/language.service';

const INITIAL_PLAYBACK_STATE: PlaybackState = {
  status: 'idle',
  currentTime: 0,
  startTime: 0,
  endTime: 0,
  speed: 1,
  events: [],
};

@Component({
  selector: 'app-chart-page',
  standalone: true,
  imports: [
    CommonModule,
    ChartCanvasComponent,
    MapControlsComponent,
    LeftPanelComponent,
    ChartManagerComponent,
    ChartTopBarComponent,
    AisTargetDetailsComponent,
    PlaybackBarComponent,
    EnvironmentTimelineComponent,
    InstrumentsDrawerComponent,
    ChartLegendComponent,
    AppIconComponent,
    AutopilotChartControlComponent,
    ActiveCourseComponent,
    TranslatePipe,
    SimulationRunBannerComponent,
    MeteoWidgetComponent,
    AppBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chart.page.html',
  styleUrl: './chart.page.scss',
})
export class ChartPage implements AfterViewInit, OnDestroy {
  private readonly language = inject(LanguageService);
  private readonly facade = inject(ChartFacadeService);
  private readonly chartSettings = inject(ChartSettingsService);
  private readonly environment = inject(APP_ENVIRONMENT);
  private readonly environmentApi = inject(EnvironmentApiService);
  // Weather tiles need an OpenWeatherMap key, and are always "now": GRIB wind brings its own speed cells.
  private readonly tileLayersSignal = toSignal(
    this.environmentApi.layers$.pipe(
      map((layers) => new Set(layers.filter((layer) => layer.provider !== 'GRIB' && !!layer.tileUrl).map((layer) => layer.id as string))),
    ),
    { initialValue: new Set<string>() },
  );
  private readonly fullscreenService = inject(ChartFullscreenService);
  private readonly anchorWatchService = inject(AnchorWatchService);
  private readonly measurementService = inject(MeasurementService);
  private readonly gpxExportService = inject(GpxExportService);
  private readonly resourcesFacade = inject(ResourcesFacadeService);
  private readonly datapointStore = inject(DatapointStoreService);
  private readonly aisStore = inject(AisStoreService);
  private readonly playbackStore = inject(PlaybackStoreService);
  private readonly encDepthAhead = inject(EncDepthAheadService);
  private readonly chartEngineApi = inject(ChartEngineApiService);
  private readonly alarmStore = inject(AlarmStoreService);
  private readonly zone = inject(NgZone);
  private readonly route = inject(ActivatedRoute);

  private readonly engine = new MapLibreEngineService(); // Engine logic maintained
  private baseFailureWindow: { sourceId: string; count: number; startedAt: number } | null = null;
  private canvasComponent: ChartCanvasComponent | undefined;
  private mapInitialized = false;

  @ViewChild(ChartCanvasComponent)
  set canvasComponentRef(component: ChartCanvasComponent | undefined) {
    this.canvasComponent = component;
    this.tryInitMap();
  }

  // View Models (from Facade)
  readonly canvasVm$ = this.facade.canvasVm$;
  readonly controlsVm$ = this.facade.controlsVm$;
  readonly topBarVm$ = this.facade.topBarVm$;
  readonly waypointVm$ = this.facade.waypointListVm$;
  readonly routesVm$ = this.facade.routesPanelVm$;

  // UI State
  readonly isFullscreen = this.fullscreenService.isFullscreen;
  readonly showInstruments = signal(false);
  readonly showLegend = signal(false);
  readonly chartManagerOpen = signal(false);
  readonly chartManagerStartSection = signal<ManagerSection>('active');
  readonly selectedPackageGeometry = signal<AreaGeometry | null>(null);
  /** Map view [west, south, east, north] after the last move, for "cells in view" lookups. */
  readonly viewBounds = signal<[number, number, number, number] | null>(null);
  /** Tide stations in view when the layer is on; null hides it. */
  private readonly tideStationsSignal = toSignal(
    combineLatest([
      toObservable(this.viewBounds),
      this.chartSettings.settings$.pipe(map((settings) => settings.showTideStations), distinctUntilChanged()),
    ]).pipe(
      debounceTime(500),
      switchMap(([bounds, show]) => show && bounds
        ? this.environmentApi.getTideStations(bounds).pipe(map((result) => result.stations), catchError(() => of([])))
        : of(null)),
    ),
    { initialValue: null },
  );
  readonly areaSelectionMode = signal<Exclude<AreaSelectionMode, 'viewport'> | null>(null);
  readonly areaSelectionPurpose = signal<'package' | 'weather'>('package');
  readonly showWeather = signal(false);
  readonly noBaseMap = signal(false);
  /** Next chart tap picks the point for the quick forecast. */
  readonly pickingForecastPoint = signal(false);
  private readonly weatherApi = inject(WeatherApiService);
  private readonly weatherRouting = inject(WeatherRoutingService);
  readonly leftPanelOpen = signal(false); // the chart opens clear; lists open from the tools rail
  readonly leftPanelTab = signal<ChartLeftPanelTab>('ais');
  readonly aisSortBy = signal<AisSortBy>('distance');
  readonly addWaypointMode = signal(false);

  // Anchor Watch State (wired to service in M4)
  private readonly anchorWatchState = toSignal(this.anchorWatchService.state$, {
    initialValue: this.anchorWatchService.snapshot,
  });
  readonly anchorWatchActive = computed(() => this.anchorWatchState().active);

  // Measurement State
  private readonly measurementStateSignal = toSignal(this.measurementService.state$, {
    initialValue: this.measurementService.snapshot,
  });
  readonly measurementActive = computed(() => this.measurementStateSignal().active);

  // Instruments State (M6)
  private readonly ownPositionSignal = toSignal(selectPosition(this.datapointStore), {
    initialValue: null,
  });
  readonly aisTargets = computed(() => {
    const v = this.ownPositionSignal()?.value;
    const ownShip = v?.latitude != null && v?.longitude != null ? { lat: v.latitude, lon: v.longitude } : null;
    // The chart panel shows the 50 most relevant targets.
    return sortAisTargets(this.aisStore.targets().values(), this.aisSortBy(), ownShip).slice(0, 50);
  });
  readonly selectedAisMmsi = signal<string | null>(null);
  readonly selectedAisTarget = computed(() => {
    const mmsi = this.selectedAisMmsi();
    return mmsi ? this.aisStore.targets().get(mmsi) : null;
  });

  // Readings for the navigation data bar
  private readonly rawSog = toSignal(selectSog(this.datapointStore), { initialValue: null });
  private readonly rawCog = toSignal(selectCog(this.datapointStore), { initialValue: null });
  private readonly rawDepth = toSignal(selectDepth(this.datapointStore), { initialValue: null });
  private readonly rawHdg = toSignal(selectHeading(this.datapointStore), { initialValue: null });
  private readonly rawAws = toSignal(selectAws(this.datapointStore), { initialValue: null });
  private readonly rawAwa = toSignal(selectAwa(this.datapointStore), { initialValue: null });

  // Units and the shallow threshold come from Settings; the data bar gets display-unit numbers.
  private readonly preferences = inject(PreferencesService);
  private readonly prefs = toSignal(this.preferences.prefs$, { initialValue: this.preferences.snapshot });
  readonly speedUnit = computed(() => this.prefs().units.speed);
  readonly depthUnit = computed(() => this.prefs().units.depth);
  readonly shallowThreshold = computed(() =>
    siToDisplayUnits(this.prefs().shallowThreshold, this.depthUnit()),
  );

  readonly sog = computed(() => {
    const val = this.rawSog();
    return val?.value !== undefined && val.value !== null
      ? siToDisplayUnits(val.value, this.speedUnit())
      : null;
  });

  readonly cog = computed(() => {
    const val = this.rawCog();
    return val?.value !== undefined && val.value !== null ? toDegrees(val.value) : null;
  });

  readonly depth = computed(() => {
    const val = this.rawDepth();
    return val?.value !== undefined && val.value !== null
      ? siToDisplayUnits(val.value, this.depthUnit())
      : null;
  });

  readonly hdg = computed(() => {
    const val = this.rawHdg();
    return val?.value !== undefined && val.value !== null ? toDegrees(val.value) : null;
  });

  readonly aws = computed(() => {
    const val = this.rawAws();
    return val?.value !== undefined && val.value !== null
      ? siToDisplayUnits(val.value, this.speedUnit())
      : null;
  });

  readonly awa = computed(() => {
    const val = this.rawAwa();
    return val?.value !== undefined && val.value !== null ? toDegrees(val.value) : null;
  });

  // Map & Playback State Logic (Legacy Integration)
  private readonly baseSourceSignal = toSignal(this.facade.baseSource$);
  protected readonly encOverzoom = toSignal(this.facade.encOverzoom$, { initialValue: null });
  private readonly controlsVmSignal = toSignal(this.facade.controlsVm$, { initialValue: null });
  private readonly openSeaMapSignal = toSignal(this.facade.openSeaMapVisible$, {
    initialValue: false,
  });
  private readonly weatherTempSignal = toSignal(this.facade.weatherTemperatureVisible$, {
    initialValue: false,
  });
  private readonly weatherAirTempSignal = toSignal(this.facade.weatherAirTemperatureVisible$, {
    initialValue: false,
  });
  private readonly weatherWindSignal = toSignal(this.facade.weatherWindVisible$, {
    initialValue: false,
  });
  private readonly weatherPrecipSignal = toSignal(this.facade.weatherPrecipitationVisible$, {
    initialValue: false,
  });
  private readonly weatherCloudsSignal = toSignal(this.facade.weatherCloudsVisible$, {
    initialValue: false,
  });
  private readonly weatherPressureSignal = toSignal(this.facade.weatherPressureVisible$, {
    initialValue: false,
  });
  private readonly weatherWavesSignal = toSignal(this.facade.weatherWavesVisible$, {
    initialValue: false,
  });
  private readonly environmentCurrentsSignal = toSignal(this.facade.environmentCurrentsVisible$, {
    initialValue: false,
  });
  private readonly environmentTimeSignal = toSignal(this.facade.environmentTime$, {
    initialValue: 'latest',
  });
  private readonly chartSettingsSignal = toSignal(this.chartSettings.settings$, {
    initialValue: this.chartSettings.snapshot,
  });
  private readonly marineSourceGridSignal = computed(
    () => this.chartSettingsSignal().showMarineSourceGrid,
  );
  private readonly marineDebugVariableSignal = computed(
    () => this.chartSettingsSignal().marineDebugVariable,
  );
  private readonly encDepthVisibleSignal = computed(() => {
    const layers = this.chartSettingsSignal().encLayers;
    return layers.showDepthAreas || layers.showDepthContours || layers.showHazards;
  });
  private readonly marineMaskVisibleSignal = computed(
    () =>
      this.weatherWindSignal() ||
      this.environmentCurrentsSignal() ||
      this.weatherWavesSignal() ||
      this.weatherTempSignal(),
  );
  private readonly weatherBoundsSignal = toSignal(this.facade.weatherBounds$, {
    initialValue: [-9.05, 42.05, -8.4, 42.4] as [number, number, number, number],
  });
  private readonly weatherGeometrySignal = computed(() => weatherAreaGeometry(this.chartSettingsSignal()));
  private followViewTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly weatherOpacitySignal = toSignal(this.facade.weatherOpacity$, {
    initialValue: 0.6,
  });
  readonly showAisTracksSignal = toSignal(this.facade.showAisTracks$, { initialValue: true });
  private readonly showAisTargetsSignal = toSignal(this.facade.showAisTargets$, {
    initialValue: true,
  });
  private readonly showAisLabelsSignal = toSignal(this.facade.showAisLabels$, {
    initialValue: true,
  });
  private readonly showCpaLinesSignal = toSignal(this.facade.showCpaLines$, { initialValue: true });
  private readonly aisVesselTypeColorsSignal = toSignal(this.facade.vesselTypeColors$, {
    initialValue: { ...DEFAULT_VESSEL_TYPE_COLORS },
  });
  private readonly ownVesselIconScaleSignal = toSignal(this.facade.ownVesselIconScale$, {
    initialValue: 1.15,
  });
  private readonly aisTargetIconScaleSignal = toSignal(this.facade.aisTargetIconScale$, {
    initialValue: 0.8,
  });
  private readonly windTrackMinZoomSignal = toSignal(this.facade.windTrackMinZoom$, {
    initialValue: 0,
  });
  private readonly rangeRingsMinZoomSignal = toSignal(this.facade.rangeRingsMinZoom$, {
    initialValue: 8,
  });
  readonly orientation = toSignal(this.facade.orientation$, {
    initialValue: 'north-up' as MapOrientation,
  });
  readonly isTracking = computed(() => this.controlsVmSignal()?.autoCenter ?? false);
  private readonly waypointListVmSignal = toSignal(this.waypointVm$, {
    initialValue: { waypoints: [], activeId: null },
  });
  readonly hasActiveWaypoint = computed(() => !!this.waypointListVmSignal().activeId);
  readonly activeWaypointId = computed(() => this.waypointListVmSignal().activeId);

  private readonly vesselSignal = toSignal(this.facade.vesselUpdate$, {
    initialValue: {
      lngLat: [-8.7207, 42.2406] as [number, number],
      rotationDeg: null,
      state: 'no-fix' as 'fix' | 'stale' | 'no-fix',
    },
  });
  private readonly trackSignal = toSignal(this.facade.trackCoords$, {
    initialValue: [] as [number, number][],
  });
  private readonly vectorSignal = toSignal(this.facade.vectorUpdate$, {
    initialValue: {
      coords: [] as [number, number][],
      visible: false,
      label: null as { cogDeg: number; sogKnots: number } | null,
      timeTicks: [] as { label: string; coords: [number, number] }[],
    },
  });
  private readonly headingLineSignal = toSignal(this.facade.headingLineUpdate$, {
    initialValue: {
      coords: [] as [number, number][],
      visible: false,
      headingDeg: null as number | null,
    },
  });
  private readonly autopilotTargetSignal = toSignal(this.facade.autopilotTargetUpdate$, {
    initialValue: { coords: [] as [number, number][], visible: false },
  });
  private readonly laylinesSignal = toSignal(this.facade.laylinesUpdate$, {
    initialValue: { lines: [] as [number, number][][], visible: false },
  });
  private readonly trueWindSignal = toSignal(this.facade.trueWindUpdate$, {
    initialValue: {
      coords: [] as [number, number][],
      visible: false,
      directionDeg: 0,
      speedMps: 0,
      gustMps: null as number | null,
      source: 'true' as 'true' | 'apparent',
    },
  });
  private readonly apparentWindSignal = toSignal(this.facade.apparentWindUpdate$, {
    initialValue: {
      coords: [] as [number, number][],
      visible: false,
      directionDeg: 0,
      speedMps: 0,
      gustMps: null as number | null,
      source: 'apparent' as 'true' | 'apparent',
    },
  });
  private readonly rangeRingsSignal = toSignal(this.facade.rangeRingsUpdate$, {
    initialValue: { center: null as [number, number] | null, intervals: [] as number[] },
  });
  private readonly bearingLineSignal = toSignal(this.facade.bearingLineUpdate$, {
    initialValue: { coords: [] as [number, number][], visible: false },
  });
  private readonly centerSignal = toSignal(this.facade.mapCenter$, {
    initialValue: this.facade.initialView.center,
  });
  private readonly waypointsSignal = toSignal(this.facade.waypointsGeoJson$, {
    initialValue: { type: 'FeatureCollection', features: [] } as WaypointFeatureCollection,
  });
  private readonly routeSignal = toSignal(this.facade.routeGeoJson$, {
    initialValue: { type: 'FeatureCollection', features: [] } as RouteFeatureCollection,
  });
  private readonly savedTracksSignal = toSignal(this.facade.savedTracksGeoJson$, {
    initialValue: { type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>,
  });
  private readonly benchRouteSignal = toSignal(this.facade.benchRouteUpdate$, {
    initialValue: {
      line: { type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>,
      points: { type: 'FeatureCollection', features: [] } as FeatureCollection<Point>,
    },
  });
  private readonly aisTargetsSignal = toSignal(this.facade.aisTargetsGeoJson$, {
    initialValue: { type: 'FeatureCollection', features: [] } as FeatureCollection<Point>,
  });
  private readonly aisTracksSignal = toSignal(this.facade.aisTracksGeoJson$, {
    initialValue: { type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>,
  });
  private readonly aisPredictionsSignal = toSignal(this.facade.aisPredictionsGeoJson$, {
    initialValue: { type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>,
  });
  private readonly cpaLinesSignal = toSignal(this.facade.cpaLinesGeoJson$, {
    initialValue: { type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>,
  });
  private readonly encDepthAheadSignal = toSignal(this.encDepthAhead.state$, {
    initialValue: {
      status: 'idle',
      response: null,
      message: 'Waiting for navigation data',
    } as const,
  });
  private readonly activeAlarmsSignal = toSignal(this.alarmStore.activeAlarms$, {
    initialValue: [],
  });

  // Playback Logic
  readonly playbackState = toSignal(this.playbackStore.state$, {
    initialValue: INITIAL_PLAYBACK_STATE,
  });
  readonly isPlaybackActive = computed(() => {
    const status = this.playbackState().status;
    return status === 'ready' || status === 'playing' || status === 'paused';
  });
  private readonly playbackLatSignal = toSignal(
    this.playbackStore.frameForPath(PLAYBACK_POSITION_LAT_PATH),
    { initialValue: null },
  );
  private readonly playbackLonSignal = toSignal(
    this.playbackStore.frameForPath(PLAYBACK_POSITION_LON_PATH),
    { initialValue: null },
  );
  private readonly playbackVesselSignal = computed(() => {
    if (!this.isPlaybackActive()) return null;
    const lat = this.playbackLatSignal();
    const lon = this.playbackLonSignal();
    if (!lat || !lon) return null;
    return {
      lngLat: [lon.value, lat.value] as [number, number],
      rotationDeg: null,
      state: 'fix' as 'fix' | 'stale' | 'no-fix',
    };
  });
  // Waypoints count derived from features
  readonly waypointCount = computed(() => this.waypointsSignal().features.length);

  constructor() {
    // Layer catalogue at start, so a saved GRIB wind layer is drawn right before the panel is opened.
    this.environmentApi.refresh().subscribe();
    if (this.route.snapshot.queryParamMap.get('manager') === 'maps') {
      this.handleOpenChartManager();
    }

    effect(() => {
      const stations = this.tideStationsSignal();
      const selected = this.chartSettingsSignal().tideStationId;
      this.runMapUpdate(() => this.engine.setTideStations(stations, selected));
    });
    effect(() => {
      const lines = this.weatherRouting.mapLines();
      this.runMapUpdate(() => this.engine.setWeatherRoute(lines));
    });
    // Click modes need the map position even over weather cells, which cover the whole map.
    effect(() => this.engine.setRawClicks(this.pickingForecastPoint() || this.addWaypointMode() || this.measurementActive()));
    effect(() => {
      const state = this.encDepthAheadSignal();
      const response = state.response;
      this.runMapUpdate(() =>
        this.engine.updateEncDepthAdvisory(
          response?.sector ?? null,
          response?.hazards ?? null,
          state.status === 'danger',
        ),
      );
    });
    effect(() => {
      const shallowActive = this.activeAlarmsSignal().some((alarm) => alarm.id === 'shallow-water');
      this.runMapUpdate(() => this.engine.setShallowWaterAlarmActive(shallowActive));
    });

    // ---- Coalesced Map Engine Effects ----
    // Replaces ~40 individual effects with 2 coalesced effects:
    // 1. Navigation data (high frequency): vessel, track, vector, AIS, etc.
    // 2. Configuration (low frequency): orientation, scales, weather, visibility.
    // This reduces Angular's effect scheduling overhead from ~40 RAF callbacks to 2.
    createCoalescedMapEffect(
      {
        playbackVesselSignal: () => this.playbackVesselSignal(),
        vesselSignal: () => this.vesselSignal(),
        trackSignal: () => this.trackSignal(),
        vectorSignal: () => this.vectorSignal(),
        headingLineSignal: () => this.headingLineSignal(),
        autopilotTargetSignal: () => this.autopilotTargetSignal(),
        laylinesSignal: () => this.laylinesSignal(),
        trueWindSignal: () => this.trueWindSignal(),
        apparentWindSignal: () => this.apparentWindSignal(),
        waypointsSignal: () => this.waypointsSignal(),
        routeSignal: () => this.routeSignal(),
        savedTracksSignal: () => this.savedTracksSignal(),
        benchRouteSignal: () => this.benchRouteSignal(),
        centerSignal: () => this.centerSignal(),
        rangeRingsSignal: () => this.rangeRingsSignal(),
        bearingLineSignal: () => this.bearingLineSignal(),
        aisTargetsSignal: () => this.aisTargetsSignal(),
        aisTracksSignal: () => this.aisTracksSignal(),
        aisPredictionsSignal: () => this.aisPredictionsSignal(),
        cpaLinesSignal: () => this.cpaLinesSignal(),
        measurementStateSignal: () => this.measurementStateSignal(),
        anchorWatchState: () => this.anchorWatchState(),
      },
      this.engine,
      (update) => this.runMapUpdate(update),
    );

    createCoalescedConfigEffect(
      {
        baseSourceSignal: () => this.baseSourceSignal(),
        orientation: () => this.orientation(),
        aisVesselTypeColorsSignal: () => this.aisVesselTypeColorsSignal(),
        ownVesselIconScaleSignal: () => this.ownVesselIconScaleSignal(),
        aisTargetIconScaleSignal: () => this.aisTargetIconScaleSignal(),
        windTrackMinZoomSignal: () => this.windTrackMinZoomSignal(),
        rangeRingsMinZoomSignal: () => this.rangeRingsMinZoomSignal(),
        openSeaMapSignal: () => this.openSeaMapSignal(),
        weatherTempSignal: () => this.weatherTempSignal(),
        weatherAirTempSignal: () => this.weatherAirTempSignal(),
        weatherWindSignal: () => this.weatherWindSignal(),
        weatherPrecipSignal: () => this.weatherPrecipSignal(),
        weatherCloudsSignal: () => this.weatherCloudsSignal(),
        weatherPressureSignal: () => this.weatherPressureSignal(),
        weatherWavesSignal: () => this.weatherWavesSignal(),
        environmentCurrentsSignal: () => this.environmentCurrentsSignal(),
        environmentTimeSignal: () => this.environmentTimeSignal(),
        weatherBoundsSignal: () => this.weatherBoundsSignal(),
        weatherGeometrySignal: () => this.weatherGeometrySignal(),
        marineSourceGridSignal: () => this.marineSourceGridSignal(),
        marineDebugVariableSignal: () => this.marineDebugVariableSignal(),
        encDepthVisibleSignal: () => this.encDepthVisibleSignal(),
        marineMaskVisibleSignal: () => this.marineMaskVisibleSignal(),
        weatherOpacitySignal: () => this.weatherOpacitySignal(),
        showAisTargetsSignal: () => this.showAisTargetsSignal(),
        showAisLabelsSignal: () => this.showAisLabelsSignal(),
        showCpaLinesSignal: () => this.showCpaLinesSignal(),
      },
      this.engine,
      (layer) => this.weatherTileUrl(layer),
      (layer) => this.environmentVectorUrl(layer),
      (layer) => this.environmentFieldUrl(layer),
    );
  }

  ngAfterViewInit(): void {
    this.tryInitMap();
  }

  private chartInformationRequest: { unsubscribe(): void } | null = null;

  private tryInitMap(): void {
    if (this.mapInitialized) {
      return;
    }

    const container = this.canvasComponent?.mapContainer?.nativeElement;
    if (!container) {
      return;
    }

    this.engine.setClickHandler((lngLat) =>
      this.zone.run(() => {
        if (this.pickingForecastPoint()) {
          this.weatherApi.setPoint({ latitude: lngLat[1], longitude: lngLat[0] });
          this.pickingForecastPoint.set(false);
          this.showWeather.set(true);
          return;
        }
        if (this.measurementActive()) {
          this.measurementService.addPoint(lngLat);
          return;
        }
        if (this.addWaypointMode()) {
          this.facade.addWaypointAt(lngLat);
          return;
        }
        if (this.baseSourceSignal()?.id === IHM_WMS_CHART_SOURCE_ID) {
          const safetyDepth = this.chartSettingsSignal().safetyDepth;
          // The popup opens at once; only the last point tapped gets its answer.
          this.chartInformationRequest?.unsubscribe();
          this.runMapUpdate(() => this.engine.showChartInformation(lngLat, { status: 'loading' }));
          this.chartInformationRequest = this.chartEngineApi
            .ihmFeatureInfo(lngLat[0], lngLat[1], this.engine.currentZoom())
            .subscribe({
              next: (info) => this.runMapUpdate(() => this.engine.showChartInformation(
                lngLat,
                { status: 'ready', features: info.features, disclaimer: 'Public IHM chart, not for navigation. It does not feed the safety alarms.' },
                safetyDepth,
                true,
              )),
              error: () => this.runMapUpdate(() =>
                this.engine.showChartInformation(lngLat, { status: 'error' }, safetyDepth, true)),
            });
        }
      }),
    );
    this.engine.setFeatureClickHandler((event) => {
      this.zone.run(() => {
        if (event.layerId === 'chart-waypoints-layer') {
          const waypointId =
            typeof event.properties?.id === 'string' && event.properties.id.trim().length > 0
              ? event.properties.id
              : null;
          if (waypointId) {
            this.facade.selectWaypoint(waypointId);
          }
          return;
        }
        if (event.layerId === 'chart-ais-layer' && event.properties?.mmsi) {
          this.selectedAisMmsi.set(event.properties.mmsi);
        }
        if (event.layerId === 'chart-tide-stations-layer' && typeof event.properties?.id === 'string') {
          this.chartSettings.setTideStation(event.properties.id);
          this.chartManagerStartSection.set('environment');
          this.chartManagerOpen.set(true);
          this.showWeather.set(false);
        }
      });
    });
    this.engine.setWaypointDropHandler((drop) => this.zone.run(() => this.facade.dropWaypoint(drop)));
    this.engine.setBaseMapHandler((available) => this.zone.run(() => this.noBaseMap.set(!available)));
    this.engine.setErrorHandler((message, sourceId, baseSourceId) => {
      this.zone.run(() => {
        this.facade.recordMapError(message, sourceId);
        this.handleBaseSourceFailure(message, sourceId, baseSourceId);
      });
    });
    // Feed the live map zoom into the view-model so zoom-aware overlays (min-length
    // COG/heading/wind vectors) stay visible when zoomed out.
    this.engine.setZoomHandler((zoom, center) => {
      this.facade.setViewportZoom(zoom, center);
      const ring = this.engine.getViewportGeometry()?.coordinates[0];
      const bounds: [number, number, number, number] | null = ring
        ? [ring[0]![0]!, ring[0]![1]!, ring[2]![0]!, ring[2]![1]!]
        : null;
      this.viewBounds.set(bounds);
      // Weather area follows the view once panning settles, so layers are not refetched mid-gesture.
      if (this.followViewTimer) clearTimeout(this.followViewTimer);
      if (bounds) this.followViewTimer = setTimeout(() => this.chartSettings.followViewBounds(bounds), 700);
    });

    this.zone.runOutsideAngular(() => {
      this.engine.init(container, { ...this.facade.initialView, chartEngineApiUrl: this.environment.chartEngineApiUrl });
    });
    this.mapInitialized = true;
  }

  private runMapUpdate(update: () => void): void {
    this.zone.runOutsideAngular(update);
  }

  ngOnDestroy(): void {
    if (this.followViewTimer) clearTimeout(this.followViewTimer);
    this.engine.destroy();
    this.mapInitialized = false;
  }

  // ---- Event Handlers ----

  handleZoomIn() {
    this.engine.zoomIn();
  } // Using engine directly for standard zoom
  handleZoomOut() {
    this.engine.zoomOut();
  }

  handleCenter() {
    this.facade.centerOnVessel();
  }

  handleCenterAndFollow() {
    // Single button behavior:
    // - If tracking is active: disable it.
    // - If tracking is inactive: center and enable it.
    if (this.isTracking()) {
      this.facade.toggleAutoCenter();
      return;
    }

    this.facade.centerOnVessel();
  }

  handleToggleOrientation() {
    this.facade.toggleOrientation();
  }

  handleToggleAutoCenter() {
    this.facade.toggleAutoCenter();
  }

  handleToggleBaseLayer() {
    void this.facade.selectNextAvailableChartSource();
  }

  handleToggleOpenSeaMap() {
    this.facade.toggleOpenSeaMap();
  }

  handleToggleAisTracks() {
    this.facade.toggleAisTracks();
  }

  handleToggleMeasure() {
    // Keep measure and add-waypoint modes mutually exclusive.
    if (!this.measurementActive() && this.addWaypointMode()) {
      this.addWaypointMode.set(false);
    }
    this.measurementService.toggle();
  }

  handleAddWaypoint() {
    const next = !this.addWaypointMode();
    this.addWaypointMode.set(next);
    // Keep measure and add-waypoint modes mutually exclusive.
    if (next && this.measurementActive()) {
      this.measurementService.toggle();
    }
  }

  handleToggleTrack() {
    this.facade.toggleTrack();
  }

  handleToggleVector() {
    this.facade.toggleVector();
  }

  handleToggleTrueWind() {
    this.facade.toggleTrueWind();
  }

  handleToggleRangeRings() {
    this.facade.toggleRangeRings();
  }

  handleChangeRangeRings(intervals: number[]) {
    this.facade.setRangeRingIntervals(intervals);
  }

  handleToggleAisTargets() {
    this.facade.toggleAisTargets();
  }

  handleToggleAisLabels() {
    this.facade.toggleAisLabels();
  }

  handleToggleCpaLines() {
    this.facade.toggleCpaLines();
  }

  handleToggleLeftPanel() {
    this.leftPanelOpen.set(!this.leftPanelOpen());
  }

  handleLeftPanelTabChange(tab: ChartLeftPanelTab) {
    this.leftPanelTab.set(tab);
  }

  async handleSelectChartSource(source: ChartSourceOptionVm): Promise<void> {
    const shown = await this.facade.selectChartSource(source.id);
    if (!shown || !source.bounds) return;
    const [west, south, east, north] = source.bounds;
    const view = this.viewBounds();
    const inView = view && view[0] <= east && view[2] >= west && view[1] <= north && view[3] >= south;
    if (source.availability === 'out-of-coverage' || !inView) this.handleViewCoverage(source.bounds);
  }

  handleDownloadChart(request: ChartDownloadRequest): void {
    this.facade.downloadChart(request);
  }

  handleStartChartEngine(): void {
    this.facade.startChartEngine();
  }

  handleImportChart(request: ChartImportRequestVm) {
    this.facade.importChart(request);
  }

  handleDeleteChart(chartId: string) {
    this.facade.deleteChart(chartId);
  }

  handleRefreshCatalog() {
    this.facade.refreshChartCatalog();
  }

  private handleBaseSourceFailure(message: string, sourceId?: string, baseSourceId?: string): void {
    if (!baseSourceId || baseSourceId === DEFAULT_CHART_SOURCE_ID) return;
    if (sourceId && /^(weather-|environment-|openseamap)/.test(sourceId)) return;

    const now = Date.now();
    if (
      !this.baseFailureWindow ||
      this.baseFailureWindow.sourceId !== baseSourceId ||
      now - this.baseFailureWindow.startedAt > 10_000
    ) {
      this.baseFailureWindow = { sourceId: baseSourceId, count: 1, startedAt: now };
      return;
    }

    this.baseFailureWindow.count += 1;
    if (this.baseFailureWindow.count >= 3) {
      this.baseFailureWindow = null;
      this.facade.fallbackToDefaultSource(message);
    }
  }

  handleViewCoverage(bounds: [number, number, number, number]): void {
    this.chartManagerOpen.set(false);
    // Following the boat would pull the map back at the next fix.
    if (this.isTracking()) this.facade.toggleAutoCenter();
    this.zone.runOutsideAngular(() => this.engine.fitBounds(bounds));
  }

  handlePreviewArea(bounds: [number, number, number, number]): void {
    this.zone.runOutsideAngular(() => this.engine.fitBounds(bounds));
  }

  handleSafetyDepthChange(depth: number): void {
    this.facade.setSafetyDepth(depth);
  }

  handleAreaSelectionRequest(mode: AreaSelectionMode): void {
    this.areaSelectionPurpose.set('package');
    if (mode === 'viewport') {
      const geometry = this.engine.getViewportGeometry();
      if (geometry) this.selectedPackageGeometry.set(geometry);
      return;
    }
    this.chartManagerOpen.set(false);
    this.areaSelectionMode.set(mode);
    this.zone.runOutsideAngular(() => {
      this.engine.beginAreaSelection(mode, (geometry) => {
        this.zone.run(() => {
          this.selectedPackageGeometry.set(geometry);
          this.areaSelectionMode.set(null);
          this.chartManagerStartSection.set('offline');
          this.chartManagerOpen.set(true);
        });
      });
    });
  }

  handleWeatherAreaSelectionRequest(mode: 'viewport' | 'rectangle' | 'polygon'): void {
    this.areaSelectionPurpose.set('weather');
    if (mode === 'viewport') {
      const geometry = this.engine.getViewportGeometry();
      if (geometry) {
        this.chartSettings.saveWeatherZone(this.nextWeatherZoneName(), 'viewport', geometry);
      }
      return;
    }
    this.chartManagerOpen.set(false);
    this.areaSelectionMode.set(mode);
    this.zone.runOutsideAngular(() => {
      this.engine.beginAreaSelection(mode, (geometry) => {
        this.zone.run(() => {
          this.chartSettings.saveWeatherZone(this.nextWeatherZoneName(), mode, geometry);
          this.areaSelectionMode.set(null);
          this.chartManagerStartSection.set('environment');
          this.chartManagerOpen.set(true);
        });
      });
    });
  }

  private nextWeatherZoneName(): string {
    return this.language.translate('Zone {n}', { n: this.chartSettings.snapshot.weatherZones.length + 1 });
  }

  handleSelectPackage(
    manifest: import('../../data-access/chart/chart-remote-catalog.service').PackageManifest,
  ): void {
    void this.facade.selectChartPackage(manifest);
    this.chartManagerOpen.set(false);
  }

  finishAreaSelection(): void {
    this.zone.runOutsideAngular(() => this.engine.finishAreaSelection());
  }

  cancelAreaSelection(): void {
    this.zone.runOutsideAngular(() => this.engine.cancelAreaSelection());
    this.areaSelectionMode.set(null);
    this.chartManagerStartSection.set(
      this.areaSelectionPurpose() === 'weather' ? 'environment' : 'offline',
    );
    this.chartManagerOpen.set(true);
  }

  private weatherTileUrl(providerId: string): string | null {
    const base = this.environment.chartEngineApiUrl.replace(/\/$/, '');
    const layerId: Record<string, string> = {
      'sea-temperature': 'seaTemperature',
      'air-temperature': 'airTemperature',
      'wind-speed': 'wind',
      precipitation: 'precipitation',
      clouds: 'clouds',
      pressure: 'pressure',
      waves: 'waves',
    };
    const layer = layerId[providerId];
    return layer && this.tileLayersSignal().has(layer)
      ? `${base}/environment/${layer}/${encodeURIComponent(this.environmentTimeSignal())}/{z}/{x}/{y}.png`
      : null;
  }

  private environmentVectorUrl(layerId: string): string | null {
    const base = this.environment.chartEngineApiUrl.replace(/\/$/, '');
    if (layerId === 'marineMask') {
      const params = new URLSearchParams({
        bbox: this.weatherBoundsSignal().join(','),
        area: JSON.stringify(this.weatherGeometrySignal()),
      });
      return `${base}/catalog/enc/marine-mask.geojson?${params.toString()}`;
    }
    if (layerId === 'encDepth') {
      const settings = this.chartSettingsSignal();
      const layers = [
        ...(settings.encLayers.showDepthAreas ? ['depth_areas'] : []),
        ...(settings.encLayers.showDepthContours ? ['depth_contours', 'soundings'] : []),
        ...(settings.encLayers.showHazards ? ['hazards'] : []),
      ];
      const params = new URLSearchParams({
        bbox: this.weatherBoundsSignal().join(','),
        area: JSON.stringify(this.weatherGeometrySignal()),
        safetyDepthM: String(settings.safetyDepth),
        layers: layers.join(','),
      });
      return `${base}/catalog/enc/depth-overlay.geojson?${params.toString()}`;
    }
    if (layerId === 'sourceGrid') {
      const params = new URLSearchParams({
        variable: this.marineDebugVariableSignal(),
        bbox: this.weatherBoundsSignal().join(','),
        time:
          this.environmentTimeSignal() === 'latest'
            ? new Date().toISOString()
            : this.environmentTimeSignal(),
        source: 'auto',
      });
      return `${base}/api/marine/debug/source-grid.geojson?${params.toString()}`;
    }
    if (layerId === 'wind') {
      const params = new URLSearchParams({
        bbox: this.weatherBoundsSignal().join(','),
        area: JSON.stringify(this.weatherGeometrySignal()),
      });
      // A forecast time only changes the field when an imported GRIB covers it.
      if (this.environmentTimeSignal() !== 'latest') params.set('time', this.environmentTimeSignal());
      return `${base}/weather/wind-field.geojson?${params.toString()}`;
    }
    if (['airTemperature', 'precipitation', 'clouds', 'pressure'].includes(layerId)) {
      // With an OpenWeatherMap key the layer is drawn from its tiles; without one, from Open-Meteo value cells.
      if (this.tileLayersSignal().has(layerId)) return null;
      return `${base}/weather/atmosphere/${layerId}.geojson?${new URLSearchParams({ bbox: this.weatherBoundsSignal().join(',') }).toString()}`;
    }
    if (layerId === 'waves' || layerId === 'seaTemperature') {
      const selectedTime = this.environmentTimeSignal();
      const params = new URLSearchParams({
        bbox: this.weatherBoundsSignal().join(','),
        time: selectedTime === 'latest' ? new Date().toISOString() : selectedTime,
        area: JSON.stringify(this.weatherGeometrySignal()),
      });
      const endpoint = layerId === 'waves' ? 'waves.geojson' : 'sea-temperature.geojson';
      return `${base}/api/marine/${endpoint}?${params.toString()}`;
    }
    const time = this.environmentTimeSignal();
    if (time === 'latest') return null;
    const params = new URLSearchParams({
      area: JSON.stringify(this.weatherGeometrySignal()),
      bbox: this.weatherBoundsSignal().join(','),
    });
    return `${base}/environment/${encodeURIComponent(layerId)}/${encodeURIComponent(time)}.geojson?${params.toString()}`;
  }

  private environmentFieldUrl(layerId: 'wind' | 'currents' | 'waves' | 'mask'): string {
    const base = `${this.environment.chartEngineApiUrl.replace(/\/$/, '')}/api/marine`;
    const [west, south, east, north] = this.weatherBoundsSignal();
    if (layerId === 'mask') {
      const params = new URLSearchParams({
        bbox: [west, south, east, north].join(','),
        area: JSON.stringify(this.weatherGeometrySignal()),
      });
      return `${this.environment.chartEngineApiUrl.replace(/\/$/, '')}/catalog/enc/marine-mask.geojson?${params.toString()}`;
    }
    const selectedTime = this.environmentTimeSignal();
    const params = new URLSearchParams({
      west: String(west),
      south: String(south),
      east: String(east),
      north: String(north),
      time: selectedTime === 'latest' ? new Date().toISOString() : selectedTime,
      source: 'auto',
    });
    return `${base}/${layerId}?${params.toString()}`;
  }

  handleAisSortChange(sortBy: AisSortBy) {
    this.aisSortBy.set(sortBy);
  }

  handleToggleFullscreen() {
    this.fullscreenService.toggle();
  }

  handleToggleSettingsPanel() {
    this.chartManagerOpen.update((open) => !open);
    if (this.chartManagerOpen()) {
      this.chartManagerStartSection.set('active');
      this.showWeather.set(false);
      this.leftPanelOpen.set(false);
      this.facade.refreshChartCatalog();
    }
  }

  handleOpenEnvironmentPanel(): void {
    const alreadyOpen =
      this.chartManagerOpen() && this.chartManagerStartSection() === 'environment';
    this.chartManagerOpen.set(!alreadyOpen);
    if (!alreadyOpen) {
      this.chartManagerStartSection.set('environment');
      this.showWeather.set(false);
      this.leftPanelOpen.set(false);
      this.facade.refreshChartCatalog();
    }
  }

  private handleOpenChartManager(): void {
    this.chartManagerOpen.set(true);
    this.showWeather.set(false);
    this.facade.refreshChartCatalog();
  }

  startForecastPointPick(): void {
    this.showWeather.set(false);
    this.pickingForecastPoint.set(true);
  }

  cancelForecastPointPick(): void {
    this.pickingForecastPoint.set(false);
    this.showWeather.set(true);
  }

  toggleWeather(): void {
    this.showWeather.update((open) => !open);
    if (this.showWeather()) {
      this.chartManagerOpen.set(false);
    }
  }

  handleNavigateTo(coords: { lng: number; lat: number; zoom?: number }) {
    this.engine.flyTo([coords.lng, coords.lat], coords.zoom ?? 10);
    this.chartManagerOpen.set(false);
  }

  handleOpenInstruments() {
    this.showInstruments.set(true);
  }

  handleSelectAisTarget(mmsi: string) {
    this.selectedAisMmsi.set(mmsi);
  }

  handleFollowAisTarget(mmsi: string) {
    const target = this.aisTargets().find((t) => t.mmsi === mmsi);
    if (target) {
      this.engine.flyTo([target.longitude, target.latitude], 14);
    }
  }

  handleCloseAisDetails() {
    this.selectedAisMmsi.set(null);
  }

  handleSelectWaypoint(id: string) {
    this.facade.selectWaypoint(id);
  }

  handleRenameWaypoint(event: { id: string; name: string }) {
    this.facade.renameWaypoint(event.id, event.name);
  }

  handleDeleteWaypoint(id: string) {
    this.facade.deleteWaypoint(id);
  }

  handleNavigateToWaypoint(id: string) {
    // Sets the destination and engages the autopilot in ROUTE, also from standby.
    this.resourcesFacade.navigateToWaypoint(id);
  }

  handleDeleteActiveWaypoint() {
    const activeId = this.activeWaypointId();
    if (!activeId) {
      return;
    }
    this.facade.deleteWaypoint(activeId);
  }

  handleClearActiveWaypoint() {
    this.facade.clearActiveWaypoint();
  }

  handleExportWaypointsGpx() {
    this.gpxExportService.exportWaypoints();
  }

  handleExportRouteGpx() {
    this.gpxExportService.exportRoute();
  }

  handleToggleAnchorWatch() {
    const pos = this.ownPositionSignal();
    const vesselPos: [number, number] | null =
      pos?.value?.longitude != null && pos?.value?.latitude != null
        ? [pos.value.longitude, pos.value.latitude]
        : null;
    this.anchorWatchService.toggle(vesselPos);
  }

  // ---- Playback Handlers (M8) ----

  handlePlaybackToggle() {
    const status = this.playbackState().status;
    if (status === 'playing') {
      this.playbackStore.pause();
    } else {
      this.playbackStore.play();
    }
  }

  handlePlaybackStop() {
    this.playbackStore.stop();
  }

  handlePlaybackSeek(timestamp: number) {
    this.playbackStore.seek(timestamp);
  }

  handlePlaybackSpeed(speed: number) {
    this.playbackStore.setSpeed(speed);
  }

  handlePlaybackSkipForward() {
    const state = this.playbackState();
    this.playbackStore.seek(state.currentTime + 30_000); // +30 seconds
  }

  handlePlaybackSkipBackward() {
    const state = this.playbackState();
    this.playbackStore.seek(state.currentTime - 30_000); // -30 seconds
  }
}
