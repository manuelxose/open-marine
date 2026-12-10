import { inject } from '@angular/core';
import * as maplibregl from 'maplibre-gl';
import { GLYPHS_URL, publicTileUrl } from '../../../data-access/chart/chart-engine-urls';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import type { IhmFeatureInfoFeature } from '../../../data-access/chart/chart-engine-api.service';
import { s52SymbolImage, s52SymbolSpec } from '../../../data-access/chart/s52-presentation';
import type { RouteFeatureCollection, WaypointFeatureCollection } from '../types/chart-geojson';
import type { MapOrientation } from '../types/chart-vm';
import {
  DEFAULT_VESSEL_TYPE_COLORS,
  VESSEL_TYPE_KEYS,
  getAisTargetIconId,
  getAisVesselIconId,
  type VesselTypeColors,
} from '../../../core/models/chart-vessel-types';
import { adjustHexColor, clamp, createAisIcon, createAisObjectIcon, createDangerousAisIcon, createVesselIcon, windArrowIcon, windColor } from './maplibre-icons';
import {
  ensureAisPredictionsLayer,
  ensureAisTracksLayer,
  ensureAnchorLayers,
  ensureAreaSelectionLayers,
  ensureAutopilotTargetLayer,
  ensureBearingLineLayer,
  ensureBenchRouteLayers,
  ensureCpaLinesLayer,
  ensureEncDepthAdvisoryLayer,
  ensureHeadingLineLayer,
  ensureLaylinesLayer,
  ensureMeasurementLayers,
  ensureRangeRingsLayer,
  ensureRouteLayer,
  ensureSavedTracksLayer,
  ensureTrackLayer,
  ensureTrueWindLayer,
  ensureVectorLayer,
  ensureWaypointsLayer,
  ensureTideStationLayers,
  ensureWeatherRouteLayers,
} from './maplibre-layers';
import { EMPTY_LINE, EMPTY_POINTS } from './maplibre-layer-ids';
import { MapLibreEnvironmentOverlays } from './maplibre-environment-overlays';

export interface MapLibreInitView {
  center: [number, number];
  zoom: number;
  bearing?: number;
  pitch?: number;
  /** Chart engine base URL; styles name it `http://localhost:8088`, which is wrong on a tablet. */
  chartEngineApiUrl?: string;
}

const LOCAL_CHART_ENGINE = 'http://localhost:8088';

/** Raster base maps carry no glyphs, but tide, waypoint and measurement labels need them. */
const withGlyphs = (style: string | maplibregl.StyleSpecification): string | maplibregl.StyleSpecification =>
  typeof style === 'string' || style.glyphs ? style : { ...style, glyphs: GLYPHS_URL };

export interface ChartSourceConfig {
  id: string;
  style: maplibregl.StyleSpecification | string;
}

/** A dragged waypoint (`waypointId`) or a leg midpoint dropped to insert a waypoint after `afterId`. */
export interface WaypointDrop {
  waypointId?: string;
  afterId?: string;
  lat: number;
  lon: number;
}

export interface WindMapUpdate {
  coords: [number, number][];
  visible: boolean;
  directionDeg: number;
  speedMps: number;
  gustMps: number | null;
  source: 'true' | 'apparent';
}

import { DEFAULT_STYLE, VESSEL_ICON_ID, VESSEL_ICON_STALE_ID, VESSEL_ICON_NO_FIX_ID, VESSEL_SOURCE_ID, VESSEL_HALO_LAYER_ID, VESSEL_LAYER_ID, TRACK_SOURCE_ID, TRACK_LAYER_ID, VECTOR_SOURCE_ID, VECTOR_LAYER_ID, HEADING_LINE_SOURCE_ID, HEADING_LINE_LAYER_ID, LAYLINES_SOURCE_ID, LAYLINES_LAYER_ID, WAYPOINT_SOURCE_ID, WAYPOINT_LAYER_ID, ROUTE_SOURCE_ID, ROUTE_HANDLE_LAYER_ID, TRUE_WIND_SOURCE_ID, TRUE_WIND_LAYER_ID, TRUE_WIND_ARROW_SOURCE_ID, TRUE_WIND_ARROW_LAYER_ID, TRUE_WIND_ARROW_LIGHT_ID, TRUE_WIND_ARROW_MODERATE_ID, TRUE_WIND_ARROW_STRONG_ID, APPARENT_WIND_ARROW_ID, WIND_BARB_SPEEDS, WAVE_ICON_LOW_ID, WAVE_ICON_MODERATE_ID, WAVE_ICON_HIGH_ID, APPARENT_WIND_COLOR, RANGE_RINGS_SOURCE_ID, RANGE_RINGS_LAYER_ID, BEARING_LINE_SOURCE_ID, BEARING_LINE_LAYER_ID, AUTOPILOT_TARGET_SOURCE_ID, AUTOPILOT_TARGET_LAYER_ID, BENCH_ROUTE_SOURCE_ID, BENCH_WAYPOINTS_SOURCE_ID, AIS_SOURCE_ID, AIS_LAYER_ID, AIS_FALLBACK_ICON_ID, windBarbIconId, AIS_TRACKS_SOURCE_ID, AIS_PREDICT_SOURCE_ID, CPA_LINE_SOURCE_ID, CPA_LINE_LAYER_ID, ANCHOR_SOURCE_ID, ANCHOR_CIRCLE_LAYER_ID, ANCHOR_BORDER_LAYER_ID, ANCHOR_CENTER_LAYER_ID, OPENSEAMAP_SOURCE_ID, OPENSEAMAP_LAYER_ID, TIDE_STATIONS_SOURCE_ID, TIDE_STATIONS_LAYER_ID, TIDE_STATIONS_LABEL_LAYER_ID, WEATHER_ROUTE_SOURCE_ID, MEASURE_SOURCE_ID, MEASURE_POINTS_SOURCE_ID, SAVED_TRACKS_SOURCE_ID, AREA_SELECTION_SOURCE_ID, AREA_SELECTION_FILL_LAYER_ID, AREA_SELECTION_LINE_LAYER_ID, AREA_SELECTION_POINTS_LAYER_ID, ENC_DEPTH_SOURCE_ID } from './maplibre-layer-ids';
import {
  createChartInformationFeature,
  createCircle,
  createCircleMeters,
  createWaveIcon,
  createWindArrowIcon,
  createWindBarbIcon,
  labelElement,
  estimateLabelWidth,
  stackLabelOffsets,
  VESSEL_LABEL_OFFSET_Y,
} from './maplibre-helpers';
import { LanguageService } from '../../../core/services/language.service';


export interface ChartAreaGeometry {
  type: 'Polygon';
  coordinates: number[][][];
}

const FRAME_LAYER_BUDGET = 1; // Reduced to 1 to prevent long RAF handlers.
// Each layer update (setData + marker updates) can take 20-50ms.
// With budget=1, each frame processes at most one layer, keeping RAF < 50ms.
const DIRTY_LAYER_ORDER = [
  'vessel',
  'camera',
  'aisTargets',
  'track',
  'vector',
  'headingLine',
  'laylines',
  'trueWind',
  'aisTracks',
  'aisPredictions',
  'cpaLines',
  'encDepth',
  'rangeRings',
  'bearingLine',
  'autopilotTarget',
  'waypoints',
  'route',
  'savedTracks',
  'benchRoute',
] as const;


export class MapLibreEngineService {
  private readonly language = inject(LanguageService);
  private map: maplibregl.Map | null = null;
  private mapReady = false;
  private styleGeneration = 1;
  private styleReadyGeneration = 0;
  private initializedStyleGeneration = 0;
  private readonly styleInitFrames = new Set<number>();
  private styleInitIdle: number | null = null;
  private styleInitTimer: ReturnType<typeof setTimeout> | null = null;
  private baseSource: ChartSourceConfig | null = null;
  private clickHandler: ((lngLat: [number, number]) => void) | null = null;
  /** Clicks go to the click handler even over features (picking a point under weather layers). */
  private rawClicks = false;
  private tideStations: FeatureCollection<Point> | null = null;
  private weatherRoute: FeatureCollection<LineString> | null = null;
  private featureClickHandler:
    | ((event: { featureId?: string; properties?: any; layerId: string }) => void)
    | null = null;
  // shortcut: stays set until the chart is opened again, so a restarted chart engine caches no tiles until then.
  private chartEngineDown = false;
  private probingChartEngine = false;
  private bypassSettled = false;
  private reloadTimer: number | null = null;
  private chartEngineUrl = LOCAL_CHART_ENGINE;
  private noBaseMap = false;
  private baseMapHandler: ((available: boolean) => void) | null = null;
  private errorHandler: ((message: string, sourceId?: string, baseSourceId?: string) => void) | null = null;
  private zoomHandler: ((zoom: number, center: [number, number]) => void) | null = null;
  private waypointDropHandler: ((drop: WaypointDrop) => void) | null = null;
  private pointDrag: {
    layerId: string;
    id: string;
    start: maplibregl.Point;
    lngLat: [number, number] | null;
  } | null = null;
  private pendingCenter: [number, number] | null = null;
  private appliedCenter: [number, number] | null = null;
  private appliedBearing: number | null = null;
  private orientation: MapOrientation = 'north-up';
  private resizeObserver: ResizeObserver | null = null;
  private resizeFrame: number | null = null;
  private renderFrame: number | null = null;
  private readonly dirtyLayers = new Set<string>();
  private areaSelectionMode: 'rectangle' | 'polygon' | null = null;
  private areaSelectionPoints: [number, number][] = [];
  private areaSelectionPointer: [number, number] | null = null;
  private areaSelectionComplete: ((geometry: ChartAreaGeometry) => void) | null = null;

  // Deferred marker updates: separate DOM marker work from setData() to avoid
  // long RAF handlers. Marker updates are batched into a single RAF callback.
  private pendingMarkerUpdates = new Set<() => void>();
  private markerUpdateFrame: number | null = null;

  private scheduleMarkerUpdate(update: () => void): void {
    this.pendingMarkerUpdates.add(update);
    if (this.markerUpdateFrame !== null) return;
    this.markerUpdateFrame = this.requestFrame(() => {
      this.markerUpdateFrame = null;
      const updates = Array.from(this.pendingMarkerUpdates);
      this.pendingMarkerUpdates.clear();
      for (const update of updates) {
        update();
      }
      this.resolveVesselLabelOverlap();
    });
  }

  /**
   * COG, heading and wind labels sit at their vector endpoints, which bunch up when the vectors
   * point the same way or the chart is zoomed out: stack them so none covers another.
   */
  private resolveVesselLabelOverlap(): void {
    const map = this.map;
    if (!map) return;
    const markers = [
      this.headingLabelMarker,
      this.cogLabelMarker,
      this.apparentWindLabelMarker,
      this.trueWindLabelMarker,
    ].filter((marker): marker is maplibregl.Marker => marker !== null);
    const offsets = stackLabelOffsets(
      markers.map((marker) => {
        const point = map.project(marker.getLngLat());
        return { x: point.x, y: point.y, width: estimateLabelWidth(marker.getElement().textContent ?? '') };
      }),
    );
    markers.forEach((marker, index) => {
      const dy = offsets[index] ?? VESSEL_LABEL_OFFSET_Y;
      if (marker.getOffset().y !== dy) marker.setOffset([0, dy]);
    });
  }

  // Icon cache to avoid regenerating Canvas icons on every style reload.
  // Static (shared across all instances) so icons persist between page navigations.
  private static iconsPreloaded = false;

  constructor() {
    // Pre-generate common icons on first instantiation to avoid blocking onStyleReady().
    // This prevents [Violation] 'setTimeout' handler took >50ms during map initialization.
    if (!MapLibreEngineService.iconsPreloaded) {
      MapLibreEngineService.iconsPreloaded = true;
      // Use requestIdleCallback if available, otherwise setTimeout(..., 0)
      const schedule = typeof requestIdleCallback === 'function'
        ? (cb: () => void) => requestIdleCallback(cb, { timeout: 100 })
        : (cb: () => void) => setTimeout(cb, 0);
      schedule(() => {
        this.preloadCommonIcons();
      });
    }
  }

  private preloadCommonIcons(): void {
    // Pre-generate vessel icons (most common, used on every load)
    createVesselIcon('#0284c7', '#38bdf8', true);
    createVesselIcon('#eab308', '#fde047', true);
    createVesselIcon('#6b7280', '#9ca3af', true);
    // Pre-generate wind arrow icons
    createWindArrowIcon('#22c55e');
    createWindArrowIcon('#f59e0b');
    createWindArrowIcon('#ef4444');
    createWindArrowIcon(APPARENT_WIND_COLOR);
    for (const speed of WIND_BARB_SPEEDS) createWindBarbIcon(speed);
    createWaveIcon(1);
    createWaveIcon(2);
    createWaveIcon(3);
  }

  private readonly handleMapClick = (event: maplibregl.MapMouseEvent): void => {
    if (this.areaSelectionMode) {
      this.addAreaSelectionPoint([event.lngLat.lng, event.lngLat.lat]);
      return;
    }
    if (!this.clickHandler) {
      return;
    }
    // Check if we clicked an interactive feature first (waypoints / AIS).
    if (!this.rawClicks && this.map && this.featureClickHandler) {
      const environmentLayerIds = this.environment
        .interactiveLayerIds()
        .filter((id) => Boolean(this.map?.getLayer(id)));
      const tolerance = 10;
      const features = this.map.queryRenderedFeatures([
        [event.point.x - tolerance, event.point.y - tolerance],
        [event.point.x + tolerance, event.point.y + tolerance],
      ], {
        layers: [WAYPOINT_LAYER_ID, AIS_LAYER_ID, TIDE_STATIONS_LAYER_ID, ...environmentLayerIds].filter((id) => Boolean(this.map?.getLayer(id))),
      });
      if (features.length > 0) {
        const feature = features[0];
          if (feature?.layer?.id) {
            if (feature.layer.id.startsWith('environment-')) {
              if (feature.layer.id.includes('encDepth')) {
                this.showEncDepthPopup(event.lngLat, feature.properties ?? {});
                return;
              }
              if (feature.layer.id.includes('marineMask')) {
                this.showMarineMaskPopup(event.lngLat, feature.properties ?? {});
                return;
              }
              this.environment.showEnvironmentPopup(event.lngLat, feature.layer.id, feature.properties ?? {});
            return;
          }
          const featurePropertyId = feature.properties?.['id'];
          const featureId =
            typeof feature.id === 'string'
              ? feature.id
              : typeof featurePropertyId === 'string'
                ? featurePropertyId
                : undefined;
          this.featureClickHandler({
            ...(featureId ? { featureId } : {}),
            properties: feature.properties,
            layerId: feature.layer.id,
          });
          return; // Stop propagation to plain map click.
        }
      }
    }

    this.clickHandler([event.lngLat.lng, event.lngLat.lat]);
  };

  // Waypoints and leg midpoints are dragged with mouse or one finger; the map does not pan meanwhile.
  private readonly startPointDrag = (
    event: maplibregl.MapLayerMouseEvent | maplibregl.MapLayerTouchEvent,
  ): void => {
    const feature = event.features?.[0];
    const layerId = feature?.layer.id;
    const id = layerId === WAYPOINT_LAYER_ID ? feature?.properties?.['id'] : feature?.properties?.['afterId'];
    const touch = event.type === 'touchstart';
    if (!this.map || !this.waypointDropHandler || this.areaSelectionMode || typeof id !== 'string' || !layerId) {
      return;
    }
    if (touch && (event as maplibregl.MapLayerTouchEvent).points.length > 1) {
      return;
    }
    event.preventDefault();
    this.pointDrag = { layerId, id, start: event.point, lngLat: null };
    this.map.on(touch ? 'touchmove' : 'mousemove', this.movePointDrag);
    this.map.once(touch ? 'touchend' : 'mouseup', this.endPointDrag);
  };

  private readonly movePointDrag = (event: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent): void => {
    const drag = this.pointDrag;
    if (!drag || !this.map) {
      return;
    }
    // Under the click tolerance it stays a click (select the waypoint).
    if (!drag.lngLat && event.point.dist(drag.start) <= 3) {
      return;
    }
    drag.lngLat = [event.lngLat.lng, event.lngLat.lat];
    this.map.getCanvas().style.cursor = 'grabbing';
    const geometry: Point = { type: 'Point', coordinates: drag.lngLat };
    if (drag.layerId === WAYPOINT_LAYER_ID) {
      this.lastWaypoints = {
        ...this.lastWaypoints,
        features: this.lastWaypoints.features.map((f) => (f.properties.id === drag.id ? { ...f, geometry } : f)),
      };
      (this.map.getSource(WAYPOINT_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(this.lastWaypoints);
    } else {
      this.lastRoute = {
        ...this.lastRoute,
        features: this.lastRoute.features.map((f) => (f.properties?.afterId === drag.id ? { ...f, geometry } : f)),
      };
      (this.map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(this.lastRoute);
    }
  };

  private readonly endPointDrag = (): void => {
    const drag = this.pointDrag;
    this.pointDrag = null;
    if (!this.map || !drag) {
      return;
    }
    this.map.off('mousemove', this.movePointDrag);
    this.map.off('touchmove', this.movePointDrag);
    this.map.getCanvas().style.cursor = '';
    if (!drag.lngLat) {
      return;
    }
    const [lon, lat] = drag.lngLat;
    this.waypointDropHandler?.(
      drag.layerId === WAYPOINT_LAYER_ID ? { waypointId: drag.id, lat, lon } : { afterId: drag.id, lat, lon },
    );
  };

  private readonly showGrabCursor = (): void => {
    if (this.map && !this.pointDrag) this.map.getCanvas().style.cursor = 'grab';
  };

  private readonly clearGrabCursor = (): void => {
    if (this.map && !this.pointDrag) this.map.getCanvas().style.cursor = '';
  };

  private readonly handleAreaSelectionMove = (event: maplibregl.MapMouseEvent): void => {
    if (!this.areaSelectionMode || this.areaSelectionPoints.length === 0) return;
    this.areaSelectionPointer = [event.lngLat.lng, event.lngLat.lat];
    this.renderAreaSelection();
  };

  private readonly handleAreaSelectionDoubleClick = (event: maplibregl.MapMouseEvent): void => {
    if (this.areaSelectionMode !== 'polygon') return;
    event.preventDefault();
    this.finishAreaSelection();
  };

  private lastVessel: {
    lngLat: [number, number] | null;
    rotationDeg: number | null;
    state: 'fix' | 'stale' | 'no-fix';
  } = {
    lngLat: null,
    rotationDeg: null,
    state: 'no-fix',
  };
  private lastTrack: [number, number][] = [];
  private lastVector: {
    coords: [number, number][];
    visible: boolean;
    label: { cogDeg: number; sogKnots: number } | null;
    timeTicks: { label: string; coords: [number, number] }[];
  } = { coords: [], visible: false, label: null, timeTicks: [] };
  private lastHeadingLine: {
    coords: [number, number][];
    visible: boolean;
    headingDeg: number | null;
  } = { coords: [], visible: false, headingDeg: null };
  private lastLaylines: { lines: [number, number][][]; visible: boolean } = {
    lines: [],
    visible: false,
  };
  private lastWaypoints: WaypointFeatureCollection =
    EMPTY_POINTS as unknown as WaypointFeatureCollection;
  private lastRoute: RouteFeatureCollection = EMPTY_LINE as RouteFeatureCollection;
  private lastSavedTracks: FeatureCollection<LineString> = EMPTY_LINE;
  private lastTrueWind: WindMapUpdate = {
    coords: [],
    visible: false,
    directionDeg: 0,
    speedMps: 0,
    gustMps: null,
    source: 'true',
  };
  private lastApparentWind: WindMapUpdate = {
    coords: [],
    visible: false,
    directionDeg: 0,
    speedMps: 0,
    gustMps: null,
    source: 'apparent',
  };
  private cogLabelMarker: maplibregl.Marker | null = null;
  private headingLabelMarker: maplibregl.Marker | null = null;
  private apparentWindLabelMarker: maplibregl.Marker | null = null;
  private cogTimeTickMarkers: maplibregl.Marker[] = [];
  private trueWindLabelMarker: maplibregl.Marker | null = null;
  private lastRangeRings: FeatureCollection<Polygon> = { type: 'FeatureCollection', features: [] };
  private lastBearingLine: { coords: [number, number][]; visible: boolean } = {
    coords: [],
    visible: false,
  };
  private lastAutopilotTarget: { coords: [number, number][]; visible: boolean } = {
    coords: [],
    visible: false,
  };
  private lastBenchRoute: {
    line: FeatureCollection<LineString>;
    points: FeatureCollection<Point>;
  } = {
    line: EMPTY_LINE,
    points: EMPTY_POINTS,
  };
  private lastAisTargets: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
  private lastAisTracks: FeatureCollection<LineString> = {
    type: 'FeatureCollection',
    features: [],
  };
  private lastAisPredictions: FeatureCollection<LineString> = {
    type: 'FeatureCollection',
    features: [],
  };
  private lastCpaLines: FeatureCollection<LineString> = { type: 'FeatureCollection', features: [] };
  private lastEncDepthAdvisory: FeatureCollection = { type: 'FeatureCollection', features: [] };
  private shallowWaterAlarmActive = false;
  private aisVesselTypeColors: VesselTypeColors = { ...DEFAULT_VESSEL_TYPE_COLORS };
  private ownVesselIconScale = 1.15;
  private aisTargetIconScale = 0.8;
  private windTrackMinZoom = 0;
  private rangeRingsMinZoom = 8;
  private showOpenSeaMap = false;
  private readonly environment = new MapLibreEnvironmentOverlays({
    language: this.language,
    map: () => this.map,
    styleGeneration: () => this.styleGeneration,
    canMutateStyle: (generation) => this.canMutateStyle(generation),
    requestFrame: (callback) => this.requestFrame(callback),
    cancelFrame: (handle) => this.cancelFrame(handle),
  });
  private aisTargetsVisible = true;
  private aisLabelsVisible = true;
  private cpaLinesVisible = true;

  init(containerEl: HTMLElement, initialView: MapLibreInitView): void {
    if (this.map) {
      return;
    }

    // Use ResizeObserver entry instead of clientWidth/clientHeight to avoid forced reflow.
    // The ResizeObserver guarantees the element has size when this init runs.
    const rect = containerEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      this.requestFrame(() => this.init(containerEl, initialView));
      return;
    }

    const style = withGlyphs(this.baseSource?.style ?? DEFAULT_STYLE);

    maplibregl.setWorkerUrl(new URL('assets/maplibre-gl-worker.mjs', document.baseURI).href);
    this.chartEngineUrl = initialView.chartEngineApiUrl?.replace(/\/$/, '') || LOCAL_CHART_ENGINE;
    this.map = new maplibregl.Map({
      // One choke point for every tile, glyph and sprite request, whichever style it came from.
      transformRequest: (url) => {
        const bound = url.startsWith(LOCAL_CHART_ENGINE) ? this.chartEngineUrl + url.slice(LOCAL_CHART_ENGINE.length) : url;
        return { url: (this.chartEngineDown && publicTileUrl(bound)) || bound };
      },
      container: containerEl,
      locale: {
        'Map.Title': this.language.translate('Chart'),
      },
      style,
      center: initialView.center,
      zoom: initialView.zoom,
      bearing: initialView.bearing ?? 0,
      pitch: initialView.pitch ?? 0,
      attributionControl: false,
      cancelPendingTileRequestsWhileZooming: true,
      fadeDuration: 0,
      maxTileCacheZoomLevels: 3,
      refreshExpiredTiles: false,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
    });

    this.map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-right');

    this.map.on('load', () => {
      // Ensure map fills container after CSS transitions complete
      this.scheduleResize();
      // Seed the initial zoom so zoom-aware consumers (e.g. min-length vectors) start correct.
      this.notifyView();
    });
    this.map.on('style.load', () => {
      this.onStyleReady(this.styleGeneration);
    });
    this.map.on('error', (event) => this.handleMapError(event));
    this.map.on('data', (event) => {
      if (this.noBaseMap && 'tile' in event && event.tile && this.relayedTile(event.sourceId)?.includes('/osm/')) this.reportBaseMap(true);
    });
    this.map.on('click', this.handleMapClick);
    const draggable = [WAYPOINT_LAYER_ID, ROUTE_HANDLE_LAYER_ID];
    this.map.on('mousedown', draggable, this.startPointDrag);
    this.map.on('touchstart', draggable, this.startPointDrag);
    this.map.on('mouseenter', draggable, this.showGrabCursor);
    this.map.on('mouseleave', draggable, this.clearGrabCursor);
    this.map.on('mousemove', this.handleAreaSelectionMove);
    this.map.on('dblclick', this.handleAreaSelectionDoubleClick);
    this.map.on('moveend', () => this.notifyView());
    // Zoom and rotation change the screen distance between label endpoints.
    this.map.on('zoomend', () => this.resolveVesselLabelOverlap());
    this.map.on('rotateend', () => this.resolveVesselLabelOverlap());
    // S-52 symbols are named by the ENC style and drawn on demand, in the palette the name carries.
    this.map.on('styleimagemissing', ({ id }) => {
      const spec = s52SymbolSpec(id);
      const ratio = this.map?.getPixelRatio() ?? 1;
      const image = spec ? s52SymbolImage(spec, ratio) : null;
      if (image && this.map && !this.map.hasImage(id)) this.map.addImage(id, image, { pixelRatio: ratio });
    });

    // Watch for container size changes (grid transitions, sidenav toggle)
    this.resizeObserver = new ResizeObserver(() => {
      this.scheduleResize();
    });
    this.resizeObserver.observe(containerEl);
  }

  setBaseSource(chartSourceConfig: ChartSourceConfig): void {
    if (
      this.baseSource?.id === chartSourceConfig.id &&
      this.baseSource.style === chartSourceConfig.style
    ) {
      return;
    }
    this.baseSource = chartSourceConfig;
    this.reportBaseMap(true);
    if (!this.map) {
      return;
    }
    this.beginStyleChange();
    // A diffed style never fires style.load, so the overlays would never be rebuilt.
    this.map.setStyle(withGlyphs(chartSourceConfig.style), { diff: false });
  }

  flyTo(center: [number, number], zoom?: number): void {
    if (!this.map) return;
    this.map.flyTo({ center, zoom: zoom ?? this.map.getZoom(), duration: 1200 });
  }

  fitBounds(bounds: [number, number, number, number]): void {
    if (!this.map) return;
    const [west, south, east, north] = bounds;
    this.map.fitBounds([[west, south], [east, north]], {
      padding: 48,
      duration: 900,
      maxZoom: 14,
    });
  }

  getViewportGeometry(): ChartAreaGeometry | null {
    if (!this.map) return null;
    const bounds = this.map.getBounds();
    const west = bounds.getWest();
    const south = bounds.getSouth();
    const east = bounds.getEast();
    const north = bounds.getNorth();
    return {
      type: 'Polygon',
      coordinates: [[
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ]],
    };
  }

  beginAreaSelection(
    mode: 'rectangle' | 'polygon',
    complete: (geometry: ChartAreaGeometry) => void,
  ): void {
    this.cancelAreaSelection();
    this.areaSelectionMode = mode;
    this.areaSelectionComplete = complete;
    this.map?.getCanvas().classList.add('chart-area-selection-active');
    this.renderAreaSelection();
  }

  finishAreaSelection(): void {
    const geometry = this.areaSelectionGeometry(false);
    if (!geometry) return;
    const complete = this.areaSelectionComplete;
    this.clearAreaSelectionState();
    this.removeAreaSelectionLayers();
    complete?.(geometry);
  }

  cancelAreaSelection(): void {
    this.clearAreaSelectionState();
    this.removeAreaSelectionLayers();
  }

  updateVesselPosition(
    lngLat: [number, number] | null,
    rotationDeg: number | null,
    state: 'fix' | 'stale' | 'no-fix' = 'fix',
  ): void {
    this.lastVessel = { lngLat, rotationDeg, state };
    if (!this.mapReady) {
      return;
    }
    this.markDirty('vessel', 'camera');
  }

  updateTrack(lineStringCoords: [number, number][]): void {
    this.lastTrack = lineStringCoords;
    if (!this.mapReady) {
      return;
    }
    this.markDirty('track');
  }

  updateVector(
    lineStringCoords: [number, number][],
    visible: boolean,
    label?: { cogDeg: number; sogKnots: number } | null,
    timeTicks?: { label: string; coords: [number, number] }[],
  ): void {
    this.lastVector = {
      coords: lineStringCoords,
      visible,
      label: label ?? null,
      timeTicks: timeTicks ?? [],
    };
    if (!this.mapReady) return;
    this.markDirty('vector');
  }

  updateHeadingLine(
    lineStringCoords: [number, number][],
    visible: boolean,
    headingDeg?: number | null,
  ): void {
    this.lastHeadingLine = { coords: lineStringCoords, visible, headingDeg: headingDeg ?? null };
    if (!this.mapReady) return;
    this.markDirty('headingLine');
  }

  updateLaylines(lines: [number, number][][], visible: boolean): void {
    this.lastLaylines = { lines, visible };
    if (!this.mapReady) {
      return;
    }
    this.markDirty('laylines');
  }

  updateWaypoints(geojson: WaypointFeatureCollection): void {
    this.lastWaypoints = geojson;
    if (!this.mapReady) {
      return;
    }
    this.markDirty('waypoints');
  }

  updateRoute(geojson: RouteFeatureCollection): void {
    this.lastRoute = geojson;
    if (!this.mapReady) {
      return;
    }
    this.markDirty('route');
  }

  updateSavedTracks(geojson: FeatureCollection<LineString>): void {
    this.lastSavedTracks = geojson;
    if (!this.mapReady) {
      return;
    }
    this.markDirty('savedTracks');
  }

  updateTrueWind(update: WindMapUpdate): void {
    this.lastTrueWind = update;
    if (!this.mapReady) {
      return;
    }
    this.markDirty('trueWind');
  }

  updateApparentWind(update: WindMapUpdate): void {
    this.lastApparentWind = update;
    if (!this.mapReady) {
      return;
    }
    this.markDirty('trueWind');
  }

  /** Bench route: waypoint markers + connecting line with active-leg highlighting. */
  updateBenchRoute(line: FeatureCollection<LineString>, points: FeatureCollection<Point>): void {
    this.lastBenchRoute = { line, points };
    if (this.mapReady) {
      this.markDirty('benchRoute');
    }
  }

  /** Autopilot target heading vector, drawn from the vessel along target_heading. */
  updateAutopilotTarget(lineStringCoords: [number, number][], visible: boolean): void {
    this.lastAutopilotTarget = { coords: lineStringCoords, visible };
    if (this.mapReady) {
      this.markDirty('autopilotTarget');
    }
  }

  updateBearingLine(lineStringCoords: [number, number][], visible: boolean): void {
    this.lastBearingLine = { coords: lineStringCoords, visible };
    if (this.mapReady) {
      this.markDirty('bearingLine');
    }
  }

  updateRangeRings(center: [number, number], intervalsNm: number[]): void {
    const features = intervalsNm.map((nm) => createCircle(center, nm));
    this.lastRangeRings = {
      type: 'FeatureCollection',
      features,
    };
    if (this.mapReady) {
      this.markDirty('rangeRings');
    }
  }

  clearRangeRings(): void {
    this.lastRangeRings = {
      type: 'FeatureCollection',
      features: [],
    };
    if (this.mapReady) {
      this.markDirty('rangeRings');
    }
  }

  setOwnVesselIconScale(scale: number): void {
    this.ownVesselIconScale = clamp(scale, 0.5, 2.5);
    const effectiveScale = this.getEffectiveOwnVesselScale(this.ownVesselIconScale);
    if (!this.map || !this.mapReady || !this.map.getLayer(VESSEL_LAYER_ID)) {
      return;
    }
    this.map.setLayoutProperty(VESSEL_LAYER_ID, 'icon-size', effectiveScale);
  }

  setAisTargetIconScale(scale: number): void {
    this.aisTargetIconScale = clamp(scale, 0.4, 2.0);
    const effectiveScale = this.getEffectiveAisTargetScale(this.aisTargetIconScale);
    if (!this.map || !this.mapReady || !this.map.getLayer(AIS_LAYER_ID)) {
      return;
    }
    this.map.setLayoutProperty(AIS_LAYER_ID, 'icon-size', effectiveScale);
  }

  setWindTrackMinZoom(minZoom: number): void {
    this.windTrackMinZoom = clamp(minZoom, 0, 24);
    if (!this.map || !this.mapReady) {
      return;
    }
    this.applyWindTrackZoomRanges();
  }

  setRangeRingsMinZoom(minZoom: number): void {
    this.rangeRingsMinZoom = clamp(minZoom, 0, 24);
    if (!this.map || !this.mapReady) {
      return;
    }
    this.applyRangeRingZoomRange();
  }

  updateView(center: [number, number] | null): void {
    this.pendingCenter = center;
    if (!this.mapReady || !this.map || !center) {
      return;
    }
    this.markDirty('camera');
  }

  /** Tide stations to draw; null hides them. */
  setTideStations(stations: Array<{ id: string; name: string; latitude: number; longitude: number }> | null, selectedId: string): void {
    this.tideStations = stations && {
      type: 'FeatureCollection',
      features: stations.map((station) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [station.longitude, station.latitude] },
        properties: { id: station.id, name: station.name, selected: station.id === selectedId },
      })),
    };
    if (this.mapReady) this.applyTideStations();
  }

  private applyTideStations(): void {
    const map = this.map;
    if (!map) return;
    ensureTideStationLayers(map);
    (map.getSource(TIDE_STATIONS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)
      ?.setData(this.tideStations ?? { type: 'FeatureCollection', features: [] });
    const visibility = this.tideStations ? 'visible' : 'none';
    for (const id of [TIDE_STATIONS_LAYER_ID, TIDE_STATIONS_LABEL_LAYER_ID]) map.setLayoutProperty(id, 'visibility', visibility);
  }

  /** Weather routing isochrones and optimal track ([lon, lat] lines); null clears them. */
  setWeatherRoute(route: { isochrones: Array<Array<[number, number]>>; track: Array<[number, number]> } | null): void {
    this.weatherRoute = route && {
      type: 'FeatureCollection',
      features: [
        ...route.isochrones.filter((line) => line.length > 1).map((coordinates) => ({
          type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates }, properties: { kind: 'isochrone' },
        })),
        { type: 'Feature', geometry: { type: 'LineString', coordinates: route.track }, properties: { kind: 'route' } },
      ],
    };
    if (this.mapReady) this.applyWeatherRoute();
  }

  private applyWeatherRoute(): void {
    const map = this.map;
    if (!map) return;
    ensureWeatherRouteLayers(map);
    (map.getSource(WEATHER_ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)
      ?.setData(this.weatherRoute ?? { type: 'FeatureCollection', features: [] });
  }

  setRawClicks(on: boolean): void {
    this.rawClicks = on;
  }

  setClickHandler(handler: ((lngLat: [number, number]) => void) | null): void {
    this.clickHandler = handler;
  }

  private addAreaSelectionPoint(point: [number, number]): void {
    if (!this.areaSelectionMode) return;
    this.areaSelectionPoints.push(point);
    this.areaSelectionPointer = null;
    if (this.areaSelectionMode === 'rectangle' && this.areaSelectionPoints.length === 2) {
      this.finishAreaSelection();
      return;
    }
    this.renderAreaSelection();
  }

  private areaSelectionGeometry(includePointer: boolean): ChartAreaGeometry | null {
    const points = [...this.areaSelectionPoints];
    if (includePointer && this.areaSelectionPointer) points.push(this.areaSelectionPointer);
    if (this.areaSelectionMode === 'rectangle' && points.length >= 2) {
      const first = points[0]!;
      const second = points[points.length - 1]!;
      return {
        type: 'Polygon',
        coordinates: [[
          [first[0], first[1]],
          [second[0], first[1]],
          [second[0], second[1]],
          [first[0], second[1]],
          [first[0], first[1]],
        ]],
      };
    }
    if (this.areaSelectionMode === 'polygon' && points.length >= 3) {
      return { type: 'Polygon', coordinates: [[...points, [...points[0]!]]] };
    }
    return null;
  }

  private renderAreaSelection(): void {
    if (!this.map || !this.map.isStyleLoaded()) return;
    this.withMap(ensureAreaSelectionLayers);
    const source = this.map.getSource(AREA_SELECTION_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    const geometry = this.areaSelectionGeometry(true);
    const pointFeatures: Feature<Point>[] = [
      ...this.areaSelectionPoints,
      ...(this.areaSelectionPointer ? [this.areaSelectionPointer] : []),
    ].map((coordinates, index) => ({
      type: 'Feature',
      id: index,
      properties: {},
      geometry: { type: 'Point', coordinates },
    }));
    const features: Array<Feature<Polygon> | Feature<LineString> | Feature<Point>> = [...pointFeatures];
    if (geometry) {
      features.unshift({ type: 'Feature', properties: {}, geometry });
    } else if (pointFeatures.length > 1) {
      features.unshift({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: pointFeatures.map((feature) => feature.geometry.coordinates) },
      });
    }
    source.setData({ type: 'FeatureCollection', features } as FeatureCollection);
  }

  private removeAreaSelectionLayers(): void {
    if (!this.map || !this.map.isStyleLoaded()) return;
    for (const layer of [AREA_SELECTION_POINTS_LAYER_ID, AREA_SELECTION_LINE_LAYER_ID, AREA_SELECTION_FILL_LAYER_ID]) {
      if (this.map.getLayer(layer)) this.map.removeLayer(layer);
    }
    if (this.map.getSource(AREA_SELECTION_SOURCE_ID)) this.map.removeSource(AREA_SELECTION_SOURCE_ID);
  }

  private clearAreaSelectionState(): void {
    this.areaSelectionMode = null;
    this.areaSelectionPoints = [];
    this.areaSelectionPointer = null;
    this.areaSelectionComplete = null;
    this.map?.getCanvas().classList.remove('chart-area-selection-active');
  }

  setWaypointDropHandler(handler: ((drop: WaypointDrop) => void) | null): void {
    this.waypointDropHandler = handler;
  }

  setFeatureClickHandler(
    handler: ((event: { featureId?: string; properties?: any; layerId: string }) => void) | null,
  ): void {
    this.featureClickHandler = handler;
  }

  /** Told when no base map image can be fetched, and again when one arrives. */
  setBaseMapHandler(handler: (available: boolean) => void): void {
    this.baseMapHandler = handler;
  }

  setErrorHandler(handler: ((message: string, sourceId?: string, baseSourceId?: string) => void) | null): void {
    this.errorHandler = handler;
  }

  /** Notified after each move so the view-model can size zoom-aware overlays and check ENC overzoom. */
  setZoomHandler(handler: ((zoom: number, center: [number, number]) => void) | null): void {
    this.zoomHandler = handler;
  }

  private notifyView(): void {
    if (!this.map) return;
    const center = this.map.getCenter();
    this.zoomHandler?.(this.map.getZoom(), [center.lng, center.lat]);
  }

  // ---- Anchor Watch Layer ----

  /**
   * Update anchor watch circle on the map.
   * Pass null position to clear.
   */
  updateAnchorWatch(
    position: [number, number] | null,
    radiusMeters: number,
    isAlarming: boolean,
  ): void {
    if (!this.map || !this.mapReady) return;

    if (!position) {
      this.clearAnchorWatch();
      return;
    }

    this.withMap(ensureAnchorLayers);

    const circleGeoJson = createCircleMeters(position, radiusMeters);
    const centerGeoJson: FeatureCollection<Point> = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: position },
          properties: {},
        },
      ],
    };

    const fillColor = isAlarming ? '#ff1744' : '#4a90d9';
    const fillOpacity = isAlarming ? 0.25 : 0.12;
    const borderColor = isAlarming ? '#ff1744' : '#4a90d9';
    const borderOpacity = isAlarming ? 0.8 : 0.5;

    // Update sources
    const circleSource = this.map.getSource(ANCHOR_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    circleSource?.setData(circleGeoJson);

    const centerSource = this.map.getSource(ANCHOR_CENTER_LAYER_ID + '-src') as
      | maplibregl.GeoJSONSource
      | undefined;
    centerSource?.setData(centerGeoJson);

    // Update paint properties
    this.map.setPaintProperty(ANCHOR_CIRCLE_LAYER_ID, 'fill-color', fillColor);
    this.map.setPaintProperty(ANCHOR_CIRCLE_LAYER_ID, 'fill-opacity', fillOpacity);
    this.map.setPaintProperty(ANCHOR_BORDER_LAYER_ID, 'line-color', borderColor);
    this.map.setPaintProperty(ANCHOR_BORDER_LAYER_ID, 'line-opacity', borderOpacity);
    this.map.setPaintProperty(ANCHOR_CENTER_LAYER_ID, 'circle-color', borderColor);
  }

  clearAnchorWatch(): void {
    if (!this.map || !this.mapReady) return;

    const circleSource = this.map.getSource(ANCHOR_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (circleSource) {
      circleSource.setData({ type: 'FeatureCollection', features: [] });
    }

    const centerSource = this.map.getSource(ANCHOR_CENTER_LAYER_ID + '-src') as
      | maplibregl.GeoJSONSource
      | undefined;
    if (centerSource) {
      centerSource.setData({ type: 'FeatureCollection', features: [] } as FeatureCollection<Point>);
    }
  }

  setOpenSeaMapVisible(visible: boolean): void {
    this.showOpenSeaMap = visible;
    if (!this.map || !this.mapReady) return;
    this.applyOpenSeaMapOverlay();
  }

  updateMeasurement(
    pointA: [number, number] | null,
    pointB: [number, number] | null,
    bearingDeg: number | null,
    distanceNm: number | null,
  ): void {
    if (!this.map || !this.mapReady) return;
    this.withMap(ensureMeasurementLayers);
    this.applyMeasurement(pointA, pointB, bearingDeg, distanceNm);
  }

  clearMeasurement(): void {
    if (!this.map || !this.mapReady) return;
    this.applyMeasurement(null, null, null, null);
  }

  destroy(): void {
    this.beginStyleChange();
    this.environment.dispose();
    this.trueWindLabelMarker?.remove();
    this.trueWindLabelMarker = null;
    this.cogLabelMarker?.remove();
    this.cogLabelMarker = null;
    this.headingLabelMarker?.remove();
    this.headingLabelMarker = null;
    this.apparentWindLabelMarker?.remove();
    this.apparentWindLabelMarker = null;
    this.clearCogTimeTicks();
    this.clearHeadingTimeTicks();
    if (this.resizeFrame !== null) {
      this.cancelFrame(this.resizeFrame);
      this.resizeFrame = null;
    }
    if (this.renderFrame !== null) {
      // renderFrame may be a setTimeout id (number) or a requestFrame id.
      // cancelFrame only works for requestFrame; clearTimeout handles both.
      clearTimeout(this.renderFrame);
      this.renderFrame = null;
    }
    if (this.markerUpdateFrame !== null) {
      this.cancelFrame(this.markerUpdateFrame);
      this.markerUpdateFrame = null;
    }
    this.pendingMarkerUpdates.clear();
    this.dirtyLayers.clear();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.map) {
      this.map.off('click', this.handleMapClick);
      this.map.off('mousemove', this.handleAreaSelectionMove);
      this.map.off('dblclick', this.handleAreaSelectionDoubleClick);
      this.map.remove();
    }
    this.map = null;
    this.mapReady = false;
    this.clickHandler = null;
    this.errorHandler = null;
    this.baseMapHandler = null;
    this.chartEngineDown = false;
    this.noBaseMap = false;
    this.bypassSettled = false;
    if (this.reloadTimer !== null) window.clearTimeout(this.reloadTimer);
    this.reloadTimer = null;
    this.pendingCenter = null;
    this.appliedCenter = null;
  }

  private beginStyleChange(): void {
    this.styleGeneration++;
    this.mapReady = false;
    this.cancelStyleInitialization();
    this.environment.cancelPending();
  }

  private cancelStyleInitialization(): void {
    for (const frame of this.styleInitFrames) {
      this.cancelFrame(frame);
    }
    this.styleInitFrames.clear();
    if (this.styleInitIdle !== null && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(this.styleInitIdle);
    }
    this.styleInitIdle = null;
    if (this.styleInitTimer !== null) {
      clearTimeout(this.styleInitTimer);
      this.styleInitTimer = null;
    }
  }

  private canMutateStyle(generation = this.styleGeneration): boolean {
    return Boolean(
      this.map &&
      generation === this.styleGeneration &&
      generation === this.styleReadyGeneration,
    );
  }

  private reportBaseMap(available: boolean): void {
    if (this.noBaseMap === !available) return;
    this.noBaseMap = !available;
    this.baseMapHandler?.(available);
  }

  /**
   * Load the failed tiles again from the public servers, once the requests queued for the engine have
   * failed too. Whole sources, not single tiles: `refreshTiles` with ids lets MapLibre draw a failed
   * tile before it has an image, which throws on every frame.
   */
  private reloadRelayedSources(): void {
    this.reloadTimer = null;
    this.bypassSettled = true;
    for (const id of Object.keys(this.map?.getStyle()?.sources ?? {})) {
      const source = this.relayedTile(id) ? (this.map?.getSource(id) as maplibregl.RasterTileSource) : undefined;
      source?.setTiles(source.tiles);
    }
  }

  /** Tile template of a source whose images the chart engine fetches from a public server. */
  private relayedTile(sourceId: unknown): string | undefined {
    const source = typeof sourceId === 'string' ? (this.map?.getSource(sourceId) as maplibregl.RasterTileSource | undefined) : undefined;
    return source?.tiles?.find((tile) => /\/proxy\/xyz\/(osm|openseamap)\//.test(tile));
  }

  /**
   * MapLibre does not say why an image failed, so ask the engine itself. While it answers it is never
   * bypassed: without internet it still serves the tiles it has stored.
   */
  private async handleTileFailure(relayed: string): Promise<void> {
    if (this.probingChartEngine) return;
    if (!this.chartEngineDown) {
      this.probingChartEngine = true;
      this.chartEngineDown = await fetch(`${this.chartEngineUrl}/health`, { mode: 'no-cors', signal: AbortSignal.timeout(4000) }).then(
        () => false,
        () => true,
      );
      this.probingChartEngine = false;
      if (!this.map) return;
    }
    if (this.chartEngineDown && !this.bypassSettled) {
      if (this.reloadTimer !== null) window.clearTimeout(this.reloadTimer);
      this.reloadTimer = window.setTimeout(() => this.reloadRelayedSources(), 500);
      return;
    }
    // A missing seamark image is normal; a missing base image leaves a hole in the chart.
    if (relayed.includes('/osm/')) this.reportBaseMap(false);
  }

  private handleMapError(event: { error?: { message: string }; sourceId?: unknown }): void {
    const relayed = this.relayedTile(event.sourceId);
    if (relayed) {
      void this.handleTileFailure(relayed);
      return;
    }
    const message = event.error?.message ?? 'Map source failed to load.';
    if (!/Failed to fetch|404|glyph|tile/i.test(message)) {
      return;
    }
    const sourceId = typeof event.sourceId === 'string' ? event.sourceId : this.baseSource?.id;
    this.errorHandler?.(message, sourceId, this.baseSource?.id);
  }

  private scheduleResize(): void {
    if (!this.map || this.resizeFrame !== null) {
      return;
    }
    this.resizeFrame = this.requestFrame(() => {
      this.resizeFrame = null;
      this.map?.resize();
    });
  }

  private markDirty(...layers: string[]): void {
    if (!this.mapReady || !this.map) {
      return;
    }
    for (const layer of layers) {
      this.dirtyLayers.add(layer);
    }
    if (this.renderFrame !== null) {
      return;
    }
    // Use setTimeout(..., 0) instead of requestFrame for the first scheduling.
    // This allows the browser to paint and process other events before flushing.
    // Subsequent flushes within the same tick will use requestFrame.
    this.renderFrame = window.setTimeout(() => {
      this.renderFrame = null;
      this.flushDirtyLayers();
    }, 0) as unknown as number;
  }

  private flushDirtyLayers(): void {
    if (!this.mapReady || !this.map || this.dirtyLayers.size === 0) {
      this.dirtyLayers.clear();
      return;
    }
    let processed = 0;
    for (const layer of DIRTY_LAYER_ORDER) {
      if (!this.dirtyLayers.has(layer)) {
        continue;
      }
      this.dirtyLayers.delete(layer);
      this.applyDirtyLayer(layer);
      processed += 1;
      if (processed >= FRAME_LAYER_BUDGET) {
        break;
      }
    }
    if (this.dirtyLayers.size > 0) {
      // Use requestFrame for subsequent flushes to stay synchronized with rendering.
      this.renderFrame = this.requestFrame(() => {
        this.renderFrame = null;
        this.flushDirtyLayers();
      });
    }
  }

  private applyDirtyLayer(layer: string): void {
    switch (layer) {
      case 'vessel':
        this.applyVessel();
        break;
      case 'track':
        this.applyTrack();
        break;
      case 'vector':
        this.applyVector();
        break;
      case 'headingLine':
        this.applyHeadingLine();
        break;
      case 'laylines':
        this.applyLaylines();
        break;
      case 'trueWind':
        this.applyTrueWind();
        break;
      case 'waypoints':
        this.applyWaypoints();
        break;
      case 'route':
        this.applyRoute();
        break;
      case 'savedTracks':
        this.applySavedTracks();
        break;
      case 'benchRoute':
        this.applyBenchRoute();
        break;
      case 'rangeRings':
        this.applyRangeRings();
        break;
      case 'bearingLine':
        this.applyBearingLine();
        break;
      case 'autopilotTarget':
        this.applyAutopilotTarget();
        break;
      case 'aisTargets':
        this.applyAisTargets();
        break;
      case 'aisTracks':
        this.applyAisTracks();
        break;
      case 'aisPredictions':
        this.applyAisPredictions();
        break;
      case 'cpaLines':
        this.applyCpaLines();
        break;
      case 'encDepth':
        this.applyEncDepthAdvisory();
        break;
      case 'camera':
        this.updateCamera();
        break;
    }
  }

  private withMap(fn: (map: maplibregl.Map) => void): void {
    if (this.map) fn(this.map);
  }

  private requestFrame(callback: FrameRequestCallback): number {
    const zoneWindow = window as Window & {
      __zone_symbol__requestAnimationFrame?: typeof requestAnimationFrame;
    };
    const raf =
      zoneWindow.__zone_symbol__requestAnimationFrame ?? window.requestAnimationFrame.bind(window);
    return raf(callback);
  }

  private cancelFrame(handle: number): void {
    const zoneWindow = window as Window & {
      __zone_symbol__cancelAnimationFrame?: typeof cancelAnimationFrame;
    };
    const cancel =
      zoneWindow.__zone_symbol__cancelAnimationFrame ?? window.cancelAnimationFrame.bind(window);
    cancel(handle);
  }

  /**
   * Show/hide a weather raster overlay (e.g. OpenWeatherMap temperature/wind),
   * served through the chart-engine tile proxy. Re-applied on every style load.
   */
  setWeatherLayer(id: string, tileUrlTemplate: string | null, visible: boolean, opacity?: number): void {
    this.environment.setWeatherLayer(id, tileUrlTemplate, visible, opacity);
  }

  /** Update the opacity of all visible weather overlays. */
  setWeatherOpacity(opacity: number): void {
    this.environment.setWeatherOpacity(opacity);
  }

  setEnvironmentVector(id: string, dataUrl: string | null, visible: boolean): void {
    this.environment.setEnvironmentVector(id, dataUrl, visible);
  }

  setEnvironmentParticles(
    kind: 'wind' | 'currents',
    fieldUrl: string | null,
    maskUrl: string | null,
    visible: boolean,
    zonePolygon: number[][][] | null = null,
  ): void {
    this.environment.setEnvironmentParticles(kind, fieldUrl, maskUrl, visible, zonePolygon);
  }

  getEnvironmentParticleMetrics(): ReturnType<MapLibreEnvironmentOverlays['getEnvironmentParticleMetrics']> {
    return this.environment.getEnvironmentParticleMetrics();
  }

  /** Force the map to recalculate its container dimensions. */
  resize(): void {
    this.scheduleResize();
  }

  setOrientation(orientation: MapOrientation): void {
    if (this.orientation === orientation) {
      return;
    }
    this.orientation = orientation;
    if (!this.map) return;
    this.markDirty('camera');
  }

  zoomIn(): void {
    this.map?.zoomIn();
  }

  zoomOut(): void {
    this.map?.zoomOut();
  }

  currentZoom(): number {
    return this.map?.getZoom() ?? 0;
  }

  showChartInformation(
    lngLat: [number, number],
    features: IhmFeatureInfoFeature[],
    disclaimer: string,
  ): void {
    if (!this.map) return;
    const content = document.createElement('article');
    content.className = 'chart-information-popup';

    const header = document.createElement('header');
    header.className = 'chart-information-popup__header';
    const headerCopy = document.createElement('div');
    const primaryFeatures = features.filter((feature) => feature.kind === 'feature');
    const contextFeatures = features.filter((feature) => feature.kind === 'context');
    const eyebrow = document.createElement('span');
    eyebrow.className = 'chart-information-popup__eyebrow';
    eyebrow.textContent = this.language.translate('Chart information');
    const heading = document.createElement('strong');
    heading.textContent = primaryFeatures.length === 1
      ? this.language.translate('1 chart object')
      : this.language.translate('{n} chart objects', { n: primaryFeatures.length });
    const position = document.createElement('span');
    position.className = 'chart-information-popup__position';
    position.textContent = `${lngLat[1].toFixed(5)}°, ${lngLat[0].toFixed(5)}°`;
    headerCopy.append(eyebrow, heading, position);
    header.append(headerCopy);

    const body = document.createElement('div');
    body.className = 'chart-information-popup__body';
    if (primaryFeatures.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'chart-information-popup__empty';
      empty.textContent = this.language.translate('There are no chart objects to query at this point.');
      body.append(empty);
    } else {
      primaryFeatures.forEach((feature) => body.append(createChartInformationFeature(feature)));
    }
    if (contextFeatures.length > 0) {
      const context = document.createElement('details');
      context.className = 'chart-information-popup__context';
      const summary = document.createElement('summary');
      summary.textContent = this.language.translate('Chart context ({n})', { n: contextFeatures.length });
      context.append(summary);
      contextFeatures.forEach((feature) =>
        context.append(createChartInformationFeature(feature)));
      body.append(context);
    }

    const footer = document.createElement('footer');
    footer.className = 'chart-information-popup__footer';
    const note = document.createElement('small');
    note.textContent = this.language.translate(disclaimer);
    footer.append(note);
    content.append(header, body, footer);
    new maplibregl.Popup({
      closeButton: true,
      className: 'chart-information-map-popup',
      maxWidth: 'min(440px, calc(100vw - 24px))',
      offset: 16,
    })
      .setLngLat(lngLat)
      .setDOMContent(content)
      .addTo(this.map);
  }

  updateAisTargets(geojson: FeatureCollection<Point>): void {
    this.lastAisTargets = geojson;
    if (this.mapReady) {
      this.markDirty('aisTargets');
    }
  }

  updateAisTracks(geojson: FeatureCollection<LineString>): void {
    this.lastAisTracks = geojson;
    if (this.mapReady) {
      this.markDirty('aisTracks');
    }
  }

  updateAisPredictions(geojson: FeatureCollection<LineString>): void {
    this.lastAisPredictions = geojson;
    if (this.mapReady) {
      this.markDirty('aisPredictions');
    }
  }

  updateCpaLines(geojson: FeatureCollection<LineString>): void {
    this.lastCpaLines = geojson;
    if (this.mapReady) {
      this.markDirty('cpaLines');
    }
  }

  updateEncDepthAdvisory(
    sector: Polygon | null,
    hazards: FeatureCollection | null,
    danger: boolean,
  ): void {
    this.lastEncDepthAdvisory = {
      type: 'FeatureCollection',
      features: [
        ...(sector ? [{
          type: 'Feature' as const,
          geometry: sector,
          properties: { featureType: 'sector', danger },
        }] : []),
        ...(hazards?.features ?? []).map((feature) => ({
          ...feature,
          properties: { ...(feature.properties ?? {}), featureType: 'hazard', danger },
        })),
      ],
    };
    if (this.mapReady) this.markDirty('encDepth');
  }

  setShallowWaterAlarmActive(active: boolean): void {
    if (this.shallowWaterAlarmActive === active) return;
    this.shallowWaterAlarmActive = active;
    if (this.mapReady) this.markDirty('vessel');
  }

  setAisVesselTypeColors(colors: VesselTypeColors): void {
    this.aisVesselTypeColors = { ...DEFAULT_VESSEL_TYPE_COLORS, ...colors };
    if (!this.map || !this.mapReady) return;
    this.ensureAisIcons();
  }

  setAisTargetsVisible(visible: boolean): void {
    this.aisTargetsVisible = visible;
    if (!this.map || !this.mapReady) return;
    const layer = this.map.getLayer(AIS_LAYER_ID);
    if (layer) {
      this.map.setLayoutProperty(AIS_LAYER_ID, 'visibility', visible ? 'visible' : 'none');
    }
  }

  setAisLabelsVisible(visible: boolean): void {
    this.aisLabelsVisible = visible;
    if (!this.map || !this.mapReady) return;
    const layer = this.map.getLayer(AIS_LAYER_ID);
    if (layer) {
      if (visible) {
        this.map.setLayoutProperty(AIS_LAYER_ID, 'text-field', ['get', 'name']);
        this.map.setLayoutProperty(AIS_LAYER_ID, 'text-offset', [0, 1.8]);
        this.map.setLayoutProperty(AIS_LAYER_ID, 'text-size', 11);
        this.map.setLayoutProperty(AIS_LAYER_ID, 'text-optional', true);
        this.map.setPaintProperty(AIS_LAYER_ID, 'text-color', '#e2e8f0');
        this.map.setPaintProperty(AIS_LAYER_ID, 'text-halo-color', '#0f172a');
        this.map.setPaintProperty(AIS_LAYER_ID, 'text-halo-width', 1);
      } else {
        this.map.setLayoutProperty(AIS_LAYER_ID, 'text-field', '');
      }
    }
  }

  setCpaLinesVisible(visible: boolean): void {
    this.cpaLinesVisible = visible;
    if (!this.map || !this.mapReady) return;
    const layer = this.map.getLayer(CPA_LINE_LAYER_ID);
    if (layer) {
      this.map.setLayoutProperty(CPA_LINE_LAYER_ID, 'visibility', visible ? 'visible' : 'none');
    }
  }

  private ensureAisLayer(): void {
    if (!this.map) return;

    this.ensureAisIcons();
    const effectiveScale = this.getEffectiveAisTargetScale(this.aisTargetIconScale);

    if (!this.map.getSource(AIS_SOURCE_ID)) {
      this.map.addSource(AIS_SOURCE_ID, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }

    if (!this.map.getLayer(AIS_LAYER_ID)) {
      this.map.addLayer({
        id: AIS_LAYER_ID,
        type: 'symbol',
        source: AIS_SOURCE_ID,
        layout: {
          'icon-image': ['case', ['has', 'iconId'], ['get', 'iconId'], AIS_FALLBACK_ICON_ID],
          'icon-size': effectiveScale,
          'icon-allow-overlap': true,
          'icon-rotation-alignment': 'map',
          'icon-rotate': ['get', 'heading'],
        },
        paint: {
          'icon-opacity': ['case', ['boolean', ['get', 'inactive'], false], 0.55, 1],
          'text-opacity': ['case', ['boolean', ['get', 'inactive'], false], 0.6, 1],
        },
      });
    }
  }

  private applyAisTargets(): void {
    if (!this.map) return;
    const source = this.map.getSource(AIS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    source?.setData(this.lastAisTargets);
  }

  private applyAisTracks(): void {
    if (!this.map) return;
    const source = this.map.getSource(AIS_TRACKS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    source?.setData(this.lastAisTracks);
  }

  private applyAisPredictions(): void {
    if (!this.map) return;
    const source = this.map.getSource(AIS_PREDICT_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    source?.setData(this.lastAisPredictions);
  }

  private applyCpaLines(): void {
    if (!this.map) return;
    const source = this.map.getSource(CPA_LINE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    source?.setData(this.lastCpaLines);
  }

  private applyEncDepthAdvisory(): void {
    if (!this.map) return;
    const source = this.map.getSource(ENC_DEPTH_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    source?.setData(this.lastEncDepthAdvisory);
  }

  private ensureAisIcons(): void {
    if (!this.map) return;

    for (const type of VESSEL_TYPE_KEYS) {
      const color = this.aisVesselTypeColors[type] ?? DEFAULT_VESSEL_TYPE_COLORS[type];
      const normalId = getAisVesselIconId(type);
      const dangerousId = getAisVesselIconId(type, true);

      this.upsertAisIcon(
        normalId,
        createAisIcon(color, adjustHexColor(color, -0.35), type),
      );
      this.upsertAisIcon(dangerousId, createDangerousAisIcon(color, type));
    }

    for (const kind of ['navigation-aid', 'shore-station', 'sart'] as const) {
      this.upsertAisIcon(getAisTargetIconId(kind, 'other'), createAisObjectIcon(kind));
      this.upsertAisIcon(
        getAisTargetIconId(kind, 'other', true),
        createAisObjectIcon(kind, true),
      );
    }
  }

  private upsertAisIcon(iconId: string, image: ImageData): void {
    this.upsertIcon(iconId, image);
  }

  private upsertIcon(iconId: string, image: ImageData, pixelRatio = 1): void {
    if (!this.map) return;

    if (this.map.hasImage(iconId)) {
      this.map.updateImage(iconId, image);
      return;
    }

    this.map.addImage(iconId, image, { pixelRatio });
  }

  private cachedBearing: number | null = null;
  private lastBearingReadTime = 0;

  private getCachedBearing(): number {
    const now = performance.now();
    // Cache bearing for 50ms to avoid repeated layout reads in the same frame
    if (this.cachedBearing !== null && now - this.lastBearingReadTime < 50) {
      return this.cachedBearing;
    }
    this.cachedBearing = this.map!.getBearing();
    this.lastBearingReadTime = now;
    return this.cachedBearing;
  }

  private updateCamera(): void {
    if (!this.map) return;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const options: any = {};

    // 1. Handle Center
    if (this.pendingCenter) {
      // Only update center if strictly needed or if we are syncing bearing too
      // When course-up, we almost always want to sync if center changes (tracking)
      if (!this.appliedCenter || !this.isSameCenter(this.appliedCenter, this.pendingCenter)) {
        options.center = this.pendingCenter;
        this.appliedCenter = [...this.pendingCenter];
      }
    }

    // 2. Handle Bearing (Orientation)
    if (this.orientation === 'north-up') {
      const current = this.getCachedBearing();
      if (Math.abs(current) > 0.01) {
        options.bearing = 0;
      }
    } else {
      // Course-up: only re-orient when heading changes meaningfully, otherwise
      // sub-degree IMU jitter restarts the camera animation on every sample.
      const heading = this.lastVessel.rotationDeg;
      if (typeof heading === 'number') {
        const reference = this.appliedBearing ?? this.getCachedBearing();
        // Ignore sub-degree IMU noise at rest. A real turn crosses this
        // threshold immediately while the map remains visually stable.
        if (this.bearingDelta(reference, heading) > 0.75) {
          options.bearing = heading;
          this.appliedBearing = heading;
        }
      }
    }

    if (Object.keys(options).length > 0) {
      // Complete before the next 10 Hz IMU sample. Longer animations are
      // continually interrupted and make the map visibly trail the sensor.
      this.map.easeTo({
        ...options,
        duration: 80,
        easing: (t) => t,
      });
    }
  }

  /** Smallest absolute angular difference between two bearings, in degrees [0, 180]. */
  private bearingDelta(a: number, b: number): number {
    return Math.abs(((a - b + 540) % 360) - 180);
  }

  private onStyleReady(generation: number): void {
    if (
      !this.map ||
      generation !== this.styleGeneration ||
      this.initializedStyleGeneration === generation
    ) {
      return;
    }
    // MapLibre's style.load means the style graph accepts mutations. Its
    // isStyleLoaded() may turn false again while newly added sources fetch
    // data, which must not stall creation of the remaining navigation layers.
    this.styleReadyGeneration = generation;
    this.initializedStyleGeneration = generation;
    this.cancelStyleInitialization();

    // Phase 1: Layer creation (heavy, blocks rendering). Spread across frames.
    const layerEnsures = [
      () => this.applyOpenSeaMapOverlay(),
      () => {
        if (this.areaSelectionMode) this.renderAreaSelection();
      },
      () => this.environment.applyWeatherOverlays(),
      () => this.ensureTrueWindIcons(),
      () => this.environment.applyEnvironmentVectors(),
      () => this.environment.applyEnvironmentParticles(),
      () => this.ensureVesselLayer(),
      () => this.withMap(ensureTrackLayer),
      () => this.withMap(ensureVectorLayer),
      () => this.withMap(ensureHeadingLineLayer),
      () => this.withMap(ensureLaylinesLayer),
      () => this.withMap(ensureTrueWindLayer),
      () => this.withMap(ensureWaypointsLayer),
      () => this.withMap(ensureRouteLayer),
      () => this.withMap(ensureSavedTracksLayer),
      () => this.withMap(ensureRangeRingsLayer),
      () => this.withMap(ensureBearingLineLayer),
      () => this.withMap(ensureAutopilotTargetLayer),
      () => this.withMap(ensureBenchRouteLayers),
      () => this.withMap(ensureAisTracksLayer),
      () => this.withMap(ensureAisPredictionsLayer),
      () => this.ensureAisLayer(),
      () => this.withMap(ensureCpaLinesLayer),
      () => this.withMap(ensureEncDepthAdvisoryLayer),
      () => this.applyTideStations(),
      () => this.applyWeatherRoute(),
    ];

    // Phase 2: Data application + camera (lighter but still can block)
    const dataApplies = [
      () => {
        // Keep the own-vessel marker above AIS targets and chart overlays.
        for (const layerId of [VESSEL_HALO_LAYER_ID, VESSEL_LAYER_ID]) {
          if (this.map?.getLayer(layerId)) {
            this.map.moveLayer(layerId);
          }
        }
      },
      () => this.applyVessel(),
      () => this.applyTrack(),
      () => this.applyVector(),
      () => this.applyHeadingLine(),
      () => this.applyLaylines(),
      () => this.applyTrueWind(),
      () => this.applyWaypoints(),
      () => this.applyRoute(),
      () => this.applySavedTracks(),
      () => this.applyRangeRings(),
      () => this.applyBearingLine(),
      () => this.applyAutopilotTarget(),
      () => this.applyBenchRoute(),
      () => this.applyAisTracks(),
      () => this.applyAisPredictions(),
      () => this.applyAisTargets(),
      () => this.applyCpaLines(),
      () => this.applyEncDepthAdvisory(),
      () => this.updateCamera(),
      () => {
        this.mapReady = true;
        // Re-apply visibility state after style swap
        this.setOwnVesselIconScale(this.ownVesselIconScale);
        this.setAisTargetIconScale(this.aisTargetIconScale);
        this.applyWindTrackZoomRanges();
        this.applyRangeRingZoomRange();
        this.setAisTargetsVisible(this.aisTargetsVisible);
        this.setAisLabelsVisible(this.aisLabelsVisible);
        this.setCpaLinesVisible(this.cpaLinesVisible);
      },
    ];

    // Spread work across multiple animation frames to prevent [Violation] RAF took >50ms.
    // Each task is measured individually. If a single task exceeds the budget,
    // the next task is deferred to the next frame.
    const BATCH_BUDGET_MS = 4; // Reduced from 5 to be more aggressive
    let phase = 0;
    let taskIndex = 0;
    const tasks = [layerEnsures, dataApplies];

    const isCurrentGeneration = (): boolean =>
      this.map !== null && generation === this.styleGeneration;

    const scheduleStyleReadyRetry = (): void => {
      if (!isCurrentGeneration() || this.styleInitTimer !== null) return;
      this.styleInitTimer = setTimeout(() => {
        this.styleInitTimer = null;
        runBatch();
      }, 16);
    };

    const scheduleFrame = (): void => {
      if (!isCurrentGeneration()) return;
      if (!this.canMutateStyle(generation)) {
        scheduleStyleReadyRetry();
        return;
      }
      const handle = this.requestFrame(() => {
        this.styleInitFrames.delete(handle);
        runBatch();
      });
      this.styleInitFrames.add(handle);
    };

    const runBatch = () => {
      if (!isCurrentGeneration()) return;
      if (!this.canMutateStyle(generation)) {
        scheduleStyleReadyRetry();
        return;
      }
      const currentTasks = tasks[phase];
      if (!currentTasks || taskIndex >= currentTasks.length) {
        // Phase complete; move to next phase or finish
        phase++;
        taskIndex = 0;
        if (phase < tasks.length) {
          scheduleFrame();
        }
        return;
      }

      const start = performance.now();
      const task = currentTasks[taskIndex];
      if (!task) {
        // Should not happen, but guard against undefined
        taskIndex++;
        scheduleFrame();
        return;
      }
      if (!this.canMutateStyle(generation)) {
        scheduleStyleReadyRetry();
        return;
      }
      taskIndex++;
      try {
        task();
      } catch (error) {
        this.handleMapError({
          error: error instanceof Error ? error : new Error(String(error)),
        });
      }
      const elapsed = performance.now() - start;

      if (elapsed > BATCH_BUDGET_MS) {
        // This single task was heavy. Yield immediately and continue on next frame.
        scheduleFrame();
        return;
      }

      // Check if we have time for another task in this frame
      if (taskIndex < currentTasks.length && performance.now() - start < BATCH_BUDGET_MS) {
        // Schedule microtask to allow browser to paint if needed
        queueMicrotask(() => {
          if (isCurrentGeneration()) runBatch();
        });
      } else if (taskIndex < currentTasks.length) {
        // Budget exceeded, continue on next frame
        scheduleFrame();
      } else {
        // Phase complete
        phase++;
        taskIndex = 0;
        if (phase < tasks.length) {
          scheduleFrame();
        }
      }
    };

    // Defer first batch to next macrotask so the 'load'/'style.load' event handler returns immediately.
    // Use requestIdleCallback if available for non-critical initialization work.
    if (typeof requestIdleCallback === 'function') {
      this.styleInitIdle = requestIdleCallback(() => {
        this.styleInitIdle = null;
        runBatch();
      }, { timeout: 50 });
    } else {
      this.styleInitTimer = setTimeout(() => {
        this.styleInitTimer = null;
        runBatch();
      }, 0);
    }
  }

  private applyOpenSeaMapOverlay(): void {
    const map = this.map;
    if (!map || !this.canMutateStyle()) return;

    const nauticalBaseActive = this.baseSource?.id === 'nautical';
    const shouldShowOverlay = nauticalBaseActive || this.showOpenSeaMap;

    if (shouldShowOverlay) {
      if (!map.getSource(OPENSEAMAP_SOURCE_ID)) {
        map.addSource(OPENSEAMAP_SOURCE_ID, {
          type: 'raster',
          tiles: ['https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'],
          tileSize: 256,
          minzoom: 8,
          maxzoom: 18,
          attribution: '&copy; <a href="https://www.openseamap.org">OpenSeaMap</a> contributors',
        });
      }
      if (!map.getLayer(OPENSEAMAP_LAYER_ID)) {
        // Insert as first overlay, before all GeoJSON layers
        map.addLayer({
          id: OPENSEAMAP_LAYER_ID,
          type: 'raster',
          source: OPENSEAMAP_SOURCE_ID,
          paint: {
            'raster-opacity': nauticalBaseActive ? 0.9 : 0.85,
            'raster-fade-duration': 0,
          },
          minzoom: 8,
        });
      } else {
        map.setPaintProperty(
          OPENSEAMAP_LAYER_ID,
          'raster-opacity',
          nauticalBaseActive ? 0.9 : 0.85,
        );
        map.setPaintProperty(OPENSEAMAP_LAYER_ID, 'raster-fade-duration', 0);
      }
      map.setLayerZoomRange(OPENSEAMAP_LAYER_ID, 8, 24);
    } else {
      if (map.getLayer(OPENSEAMAP_LAYER_ID)) {
        map.removeLayer(OPENSEAMAP_LAYER_ID);
      }
      if (map.getSource(OPENSEAMAP_SOURCE_ID)) {
        map.removeSource(OPENSEAMAP_SOURCE_ID);
      }
    }
  }

  private showEncDepthPopup(
    lngLat: maplibregl.LngLat,
    properties: Record<string, unknown>,
  ): void {
    const featureType = String(properties['featureType'] ?? '');
    const title = featureType === 'sounding'
      ? 'ENC sounding'
      : featureType === 'depthContour'
        ? 'ENC contour'
        : featureType === 'hazard'
          ? 'ENC hazard'
          : 'ENC depth area';
    const attributes = [
      ['Minimum depth', properties['shallowestDepth']],
      ['Maximum depth', properties['deepestDepth']],
      ['Sounding depth', properties['soundingDepth']],
      ['Contour depth', properties['contourDepth']],
      ['Data quality', properties['catzoc']],
      ['Minimum scale', properties['scamin']],
      ['Chart', properties['chartId']],
    ].flatMap(([label, value]) =>
      value === null || value === undefined || value === '' ? [] : [{
        label: this.language.translate(String(label)),
        acronym: null,
        value: String(value),
      }]);
    this.showChartInformation(
      [lngLat.lng, lngLat.lat],
      [{
        title: this.language.translate(title),
        objectClass: typeof properties['objectClass'] === 'string' ? properties['objectClass'] : null,
        cell: typeof properties['chartId'] === 'string' ? properties['chartId'] : null,
        kind: 'feature',
        attributes,
        details: '',
      }],
      'Advisory aid, not certified. Needs an authorised, up-to-date ENC.',
    );
  }

  private showMarineMaskPopup(
    lngLat: maplibregl.LngLat,
    properties: Record<string, unknown>,
  ): void {
    const source = properties['source'] === 'enc'
      ? this.language.translate('Authorised vector ENC')
      : this.language.translate('Coastline fallback');
    this.showChartInformation(
      [lngLat.lng, lngLat.lat],
      [{
        title: this.language.translate('Effective marine coverage'),
        objectClass: null,
        cell: null,
        kind: 'feature',
        attributes: [
          { label: this.language.translate('Source'), acronym: null, value: source },
          { label: this.language.translate('Accuracy'), acronym: null, value: String(properties['precision'] ?? this.language.translate('unknown')) },
          { label: this.language.translate('Coverage'), acronym: null, value: String(properties['coverage'] ?? this.language.translate('unknown')) },
          {
            label: this.language.translate('Partial fallback'),
            acronym: null,
            value: properties['fallbackUsed'] === true ? this.language.translate('Yes') : 'No',
          },
        ],
        details: '',
      }],
      'The outline limits the weather display; on its own it does not mark navigable water.',
    );
  }

  private applyMeasurement(
    pointA: [number, number] | null,
    pointB: [number, number] | null,
    bearingDeg: number | null,
    distanceNm: number | null,
  ): void {
    if (!this.map) return;

    // Build points
    const pointFeatures: Array<GeoJSON.Feature<GeoJSON.Point>> = [];
    if (pointA) {
      pointFeatures.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: pointA },
        properties: {},
      });
    }
    if (pointB) {
      pointFeatures.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: pointB },
        properties: {},
      });
    }

    const pointsSource = this.map.getSource(MEASURE_POINTS_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (pointsSource) {
      pointsSource.setData({ type: 'FeatureCollection', features: pointFeatures });
    }

    // Build line
    const lineFeatures: Array<GeoJSON.Feature<GeoJSON.LineString>> = [];
    if (pointA && pointB) {
      const label = `${bearingDeg !== null ? bearingDeg.toFixed(0) : '--'}° · ${distanceNm !== null ? distanceNm.toFixed(2) : '--'} NM`;
      lineFeatures.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [pointA, pointB] },
        properties: { label },
      });
    }

    const lineSource = this.map.getSource(MEASURE_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (lineSource) {
      lineSource.setData({ type: 'FeatureCollection', features: lineFeatures });
    }
  }

  private ensureVesselLayer(): void {
    if (!this.map) {
      return;
    }

    const effectiveScale = this.getEffectiveOwnVesselScale(this.ownVesselIconScale);

    this.upsertIcon(VESSEL_ICON_ID, createVesselIcon('#0284c7', '#38bdf8'), 2);
    this.upsertIcon(VESSEL_ICON_STALE_ID, createVesselIcon('#eab308', '#fde047'), 2);
    this.upsertIcon(VESSEL_ICON_NO_FIX_ID, createVesselIcon('#6b7280', '#9ca3af'), 2);

    if (!this.map.getSource(VESSEL_SOURCE_ID)) {
      this.map.addSource(VESSEL_SOURCE_ID, {
        type: 'geojson',
        data: EMPTY_POINTS,
      });
    }

    if (!this.map.getLayer(VESSEL_LAYER_ID)) {
      this.map.addLayer({
        id: VESSEL_LAYER_ID,
        type: 'symbol',
        source: VESSEL_SOURCE_ID,
        layout: {
          'icon-image': [
            'match',
            ['get', 'state'],
            'stale',
            VESSEL_ICON_STALE_ID,
            'no-fix',
            VESSEL_ICON_NO_FIX_ID,
            // default
            VESSEL_ICON_ID,
          ],
          'icon-size': effectiveScale,
          'icon-allow-overlap': true,
          'icon-rotation-alignment': 'map',
          'icon-rotate': ['get', 'heading'],
        },
      });
    }
  }

  private applyVessel(): void {
    if (!this.map) {
      return;
    }

    const source = this.map.getSource(VESSEL_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!source) {
      return;
    }

    if (!this.lastVessel.lngLat) {
      source.setData(EMPTY_POINTS);
      return;
    }

    const data: FeatureCollection<Point> = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: this.lastVessel.lngLat,
          },
          properties: {
            heading: this.lastVessel.rotationDeg ?? 0,
            state: this.lastVessel.state,
            label: this.lastVessel.state === 'no-fix' ? 'MI BARCO · SIN GPS' : 'MI BARCO',
            shallowAlarm: this.shallowWaterAlarmActive,
          },
        },
      ],
    };

    source.setData(data);
  }

  private applyTrack(): void {
    if (!this.map) {
      return;
    }

    const source = this.map.getSource(TRACK_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!source) {
      return;
    }

    if (this.lastTrack.length === 0) {
      source.setData(EMPTY_LINE);
      return;
    }

    const data: FeatureCollection<LineString> = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: this.lastTrack,
          },
          properties: {},
        },
      ],
    };

    source.setData(data);
  }

  private applyTrueWind(): void {
    if (!this.map) {
      return;
    }

    const source = this.map.getSource(TRUE_WIND_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    const arrowSource = this.map.getSource(TRUE_WIND_ARROW_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (!source || !arrowSource || !this.map.getLayer(TRUE_WIND_LAYER_ID)) {
      return;
    }

    const winds: Array<{ wind: WindMapUpdate; color: string; icon: string }> = [];
    if (this.lastTrueWind.visible && this.lastTrueWind.coords.length >= 2) {
      winds.push({
        wind: this.lastTrueWind,
        color: windColor(this.lastTrueWind.speedMps),
        icon: windArrowIcon(this.lastTrueWind.speedMps),
      });
    }
    if (this.lastApparentWind.visible && this.lastApparentWind.coords.length >= 2) {
      winds.push({
        wind: this.lastApparentWind,
        color: APPARENT_WIND_COLOR,
        icon: APPARENT_WIND_ARROW_ID,
      });
    }

    if (winds.length === 0) {
      source.setData(EMPTY_LINE);
      arrowSource.setData(EMPTY_POINTS);
      this.map.setLayoutProperty(TRUE_WIND_LAYER_ID, 'visibility', 'none');
      this.map.setLayoutProperty(TRUE_WIND_ARROW_LAYER_ID, 'visibility', 'none');
      this.trueWindLabelMarker?.remove();
      this.trueWindLabelMarker = null;
      return;
    }

    const lineFeatures: Feature<LineString>[] = winds.map(({ wind, color }) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: wind.coords },
      properties: { color },
    }));
    const arrowFeatures: Feature<Point>[] = [];
    for (const { wind, icon } of winds) {
      const endpoint = wind.coords[wind.coords.length - 1];
      if (!endpoint) {
        continue;
      }
      arrowFeatures.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: endpoint },
        properties: { direction: (wind.directionDeg + 180) % 360, icon },
      });
    }

    source.setData({ type: 'FeatureCollection', features: lineFeatures });
    arrowSource.setData({ type: 'FeatureCollection', features: arrowFeatures });
    this.map.setLayoutProperty(TRUE_WIND_LAYER_ID, 'visibility', 'visible');
    this.map.setLayoutProperty(TRUE_WIND_ARROW_LAYER_ID, 'visibility', 'visible');

    // Defer DOM marker updates to a separate RAF to avoid long RAF handlers.
    // Label the primary (true) wind when shown.
    const primary = winds[0]!;
    const labelEndpoint = primary.wind.coords[primary.wind.coords.length - 1];
    if (labelEndpoint) {
      this.scheduleMarkerUpdate(() =>
        this.updateTrueWindLabel(primary.wind, labelEndpoint, primary.color),
      );
    }

    // Separate label for apparent wind when both winds are visible
    if (winds.length >= 2) {
      const apparent = winds[1]!;
      const appEndpoint = apparent.wind.coords[apparent.wind.coords.length - 1];
      if (appEndpoint) {
        this.scheduleMarkerUpdate(() =>
          this.updateApparentWindLabel(apparent.wind, appEndpoint, APPARENT_WIND_COLOR),
        );
      }
    } else {
      this.scheduleMarkerUpdate(() => {
        this.apparentWindLabelMarker?.remove();
        this.apparentWindLabelMarker = null;
      });
    }
  }

  private applyVector(): void {
    if (!this.map) return;

    const source = this.map.getSource(VECTOR_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!source || !this.map.getLayer(VECTOR_LAYER_ID)) return;

    if (!this.lastVector.visible || this.lastVector.coords.length < 2) {
      source.setData(EMPTY_LINE);
      this.map.setLayoutProperty(VECTOR_LAYER_ID, 'visibility', 'none');
      this.cogLabelMarker?.remove();
      this.cogLabelMarker = null;
      this.clearCogTimeTicks();
      return;
    }

    const data: FeatureCollection<LineString> = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: this.lastVector.coords },
          properties: {},
        },
      ],
    };

    source.setData(data);
    this.map.setLayoutProperty(VECTOR_LAYER_ID, 'visibility', 'visible');

    // Defer DOM marker updates to a separate RAF to avoid long RAF handlers.
    // COG label at vector endpoint
    const endpoint = this.lastVector.coords[this.lastVector.coords.length - 1];
    if (endpoint && this.lastVector.label) {
      this.scheduleMarkerUpdate(() => this.updateCogLabel(endpoint, this.lastVector.label!));
    } else {
      this.scheduleMarkerUpdate(() => {
        this.cogLabelMarker?.remove();
        this.cogLabelMarker = null;
      });
    }

    // Time-tick markers along the COG predictor line
    this.scheduleMarkerUpdate(() => this.updateCogTimeTicks(this.lastVector.timeTicks));
  }

  private applyHeadingLine(): void {
    if (!this.map) return;

    const source = this.map.getSource(HEADING_LINE_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (!source || !this.map.getLayer(HEADING_LINE_LAYER_ID)) return;

    if (!this.lastHeadingLine.visible || this.lastHeadingLine.coords.length < 2) {
      source.setData(EMPTY_LINE);
      this.map.setLayoutProperty(HEADING_LINE_LAYER_ID, 'visibility', 'none');
      this.headingLabelMarker?.remove();
      this.headingLabelMarker = null;
      return;
    }

    const data: FeatureCollection<LineString> = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: this.lastHeadingLine.coords },
          properties: {},
        },
      ],
    };

    source.setData(data);
    this.map.setLayoutProperty(HEADING_LINE_LAYER_ID, 'visibility', 'visible');

    // Defer DOM marker update to a separate RAF to avoid long RAF handlers.
    // Heading label at line endpoint
    const endpoint = this.lastHeadingLine.coords[this.lastHeadingLine.coords.length - 1];
    if (endpoint && this.lastHeadingLine.headingDeg !== null) {
      this.scheduleMarkerUpdate(() =>
        this.updateHeadingLabel(endpoint, this.lastHeadingLine.headingDeg!),
      );
    } else {
      this.scheduleMarkerUpdate(() => {
        this.headingLabelMarker?.remove();
        this.headingLabelMarker = null;
      });
    }
  }

  private applyLaylines(): void {
    if (!this.map) {
      return;
    }

    const source = this.map.getSource(LAYLINES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!source || !this.map.getLayer(LAYLINES_LAYER_ID)) {
      return;
    }

    if (!this.lastLaylines.visible || this.lastLaylines.lines.length === 0) {
      source.setData(EMPTY_LINE);
      this.map.setLayoutProperty(LAYLINES_LAYER_ID, 'visibility', 'none');
      return;
    }

    const features: FeatureCollection<LineString>['features'] = [];
    for (const line of this.lastLaylines.lines) {
      if (line.length < 2) {
        continue;
      }
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: line,
        },
        properties: {},
      });
    }

    if (features.length === 0) {
      source.setData(EMPTY_LINE);
      this.map.setLayoutProperty(LAYLINES_LAYER_ID, 'visibility', 'none');
      return;
    }

    source.setData({
      type: 'FeatureCollection',
      features,
    });
    this.map.setLayoutProperty(LAYLINES_LAYER_ID, 'visibility', 'visible');
  }

  private applyWaypoints(): void {
    if (!this.map) {
      return;
    }

    const source = this.map.getSource(WAYPOINT_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    source?.setData(this.lastWaypoints ?? EMPTY_POINTS);
  }

  private applyRoute(): void {
    if (!this.map) {
      return;
    }

    const source = this.map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    source?.setData(this.lastRoute ?? EMPTY_LINE);
  }

  private applySavedTracks(): void {
    if (!this.map) {
      return;
    }
    this.withMap(ensureSavedTracksLayer);
    const source = this.map.getSource(SAVED_TRACKS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    source?.setData(this.lastSavedTracks ?? EMPTY_LINE);
  }

  private applyRangeRings(): void {
    if (!this.map) {
      return;
    }
    const source = this.map.getSource(RANGE_RINGS_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    source?.setData(this.lastRangeRings);
  }

  private applyBearingLine(): void {
    if (!this.map) {
      return;
    }

    const source = this.map.getSource(BEARING_LINE_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (!source || !this.map.getLayer(BEARING_LINE_LAYER_ID)) {
      return;
    }

    if (!this.lastBearingLine.visible || this.lastBearingLine.coords.length < 2) {
      source.setData(EMPTY_LINE);
      this.map.setLayoutProperty(BEARING_LINE_LAYER_ID, 'visibility', 'none');
      return;
    }

    const data: FeatureCollection<LineString> = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: this.lastBearingLine.coords,
          },
          properties: {},
        },
      ],
    };

    source.setData(data);
    this.map.setLayoutProperty(BEARING_LINE_LAYER_ID, 'visibility', 'visible');
  }

  private applyBenchRoute(): void {
    if (!this.map) return;
    const lineSrc = this.map.getSource(BENCH_ROUTE_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    lineSrc?.setData(this.lastBenchRoute.line);
    const ptsSrc = this.map.getSource(BENCH_WAYPOINTS_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    ptsSrc?.setData(this.lastBenchRoute.points);
  }

  private applyAutopilotTarget(): void {
    if (!this.map) {
      return;
    }

    const source = this.map.getSource(AUTOPILOT_TARGET_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (!source || !this.map.getLayer(AUTOPILOT_TARGET_LAYER_ID)) {
      return;
    }

    if (!this.lastAutopilotTarget.visible || this.lastAutopilotTarget.coords.length < 2) {
      source.setData(EMPTY_LINE);
      this.map.setLayoutProperty(AUTOPILOT_TARGET_LAYER_ID, 'visibility', 'none');
      return;
    }

    const data: FeatureCollection<LineString> = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: this.lastAutopilotTarget.coords,
          },
          properties: {},
        },
      ],
    };

    source.setData(data);
    this.map.setLayoutProperty(AUTOPILOT_TARGET_LAYER_ID, 'visibility', 'visible');
  }

  private applyWindTrackZoomRanges(): void {
    if (!this.map) {
      return;
    }
    const minZoom = this.windTrackMinZoom;
    for (const layerId of [
      TRACK_LAYER_ID,
      VECTOR_LAYER_ID,
      HEADING_LINE_LAYER_ID,
      LAYLINES_LAYER_ID,
      TRUE_WIND_LAYER_ID,
      TRUE_WIND_ARROW_LAYER_ID,
    ]) {
      if (this.map.getLayer(layerId)) {
        this.map.setLayerZoomRange(layerId, minZoom, 24);
      }
    }
  }

  private applyRangeRingZoomRange(): void {
    if (!this.map) {
      return;
    }
    if (this.map.getLayer(RANGE_RINGS_LAYER_ID)) {
      this.map.setLayerZoomRange(RANGE_RINGS_LAYER_ID, this.rangeRingsMinZoom, 24);
    }
  }

  private isSameCenter(left: [number, number], right: [number, number]): boolean {
    return Math.abs(left[0] - right[0]) < 1e-5 && Math.abs(left[1] - right[1]) < 1e-5;
  }

  private getEffectiveOwnVesselScale(scale: number): number {
    return clamp(scale, 0.3, 2.5);
  }

  private getEffectiveAisTargetScale(scale: number): number {
    return clamp(scale, 0.2, 2.0);
  }

  private ensureTrueWindIcons(): void {
    this.upsertIcon(TRUE_WIND_ARROW_LIGHT_ID, createWindArrowIcon('#22c55e'), 2);
    this.upsertIcon(TRUE_WIND_ARROW_MODERATE_ID, createWindArrowIcon('#f59e0b'), 2);
    this.upsertIcon(TRUE_WIND_ARROW_STRONG_ID, createWindArrowIcon('#ef4444'), 2);
    this.upsertIcon(APPARENT_WIND_ARROW_ID, createWindArrowIcon(APPARENT_WIND_COLOR), 2);
    for (const speed of WIND_BARB_SPEEDS) {
      this.upsertIcon(windBarbIconId(speed), createWindBarbIcon(speed), 3);
    }
    this.upsertIcon(WAVE_ICON_LOW_ID, createWaveIcon(1), 2);
    this.upsertIcon(WAVE_ICON_MODERATE_ID, createWaveIcon(2), 2);
    this.upsertIcon(WAVE_ICON_HIGH_ID, createWaveIcon(3), 2);
  }

  private updateTrueWindLabel(
    wind: WindMapUpdate,
    endpoint: [number, number],
    color: string,
  ): void {
    if (!this.map) return;
    if (!Number.isFinite(endpoint[0]) || !Number.isFinite(endpoint[1])) {
      this.trueWindLabelMarker?.remove();
      this.trueWindLabelMarker = null;
      return;
    }

    const speedKnots = wind.speedMps * 1.943844;
    const gustKnots = wind.gustMps === null ? null : wind.gustMps * 1.943844;
    const dirLabel = wind.directionDeg.toFixed(0).padStart(3, '0');
    const textParts: string[] = [];
    if (wind.source === 'apparent') {
      textParts.push(`AWA ${speedKnots.toFixed(1)} kn`);
    } else {
      textParts.push(`${dirLabel}° · ${speedKnots.toFixed(1)} kn`);
    }
    if (gustKnots !== null && gustKnots > speedKnots + 0.2) {
      textParts.push(`G ${gustKnots.toFixed(1)}`);
    }
    const text = textParts.join(' · ');

    if (!this.trueWindLabelMarker) {
      const element = document.createElement('div');
      element.style.padding = '4px 10px';
      element.style.borderRadius = '6px';
      element.style.background = 'rgba(2, 15, 23, 0.92)';
      element.style.border = '1.5px solid rgba(255, 255, 255, 0.4)';
      element.style.color = '#f8fafc';
      element.style.font = '600 12px/1.3 system-ui, sans-serif';
      element.style.whiteSpace = 'nowrap';
      element.style.pointerEvents = 'none';
      element.style.letterSpacing = '0.02em';
      element.style.backdropFilter = 'blur(8px)';
      element.style.boxShadow = '0 2px 12px rgba(0,0,0,0.5)';
      this.trueWindLabelMarker = new maplibregl.Marker({
        element,
        anchor: 'bottom',
        offset: [0, VESSEL_LABEL_OFFSET_Y],
      })
        .setLngLat(endpoint)
        .addTo(this.map);
    }

    const element = this.trueWindLabelMarker.getElement();
    // Batch DOM writes: check before modifying to avoid unnecessary invalidation.
    if (element.textContent !== text) {
      element.textContent = text;
    }
    if (element.style.borderColor !== color) {
      element.style.borderColor = color;
    }
    this.trueWindLabelMarker.setLngLat(endpoint);
  }

  // ── COG / Heading labels ────────────────────────────────────────────────

  private updateCogLabel(
    endpoint: [number, number],
    label: { cogDeg: number; sogKnots: number },
  ): void {
    if (!this.map) return;
    if (!Number.isFinite(endpoint[0]) || !Number.isFinite(endpoint[1])) {
      this.cogLabelMarker?.remove();
      this.cogLabelMarker = null;
      return;
    }

    const dirLabel = label.cogDeg.toFixed(0).padStart(3, '0');
    const text = `COG ${dirLabel}° · ${label.sogKnots.toFixed(1)} kn`;

    if (!this.cogLabelMarker) {
      const el = labelElement('#f59e0b');
      this.cogLabelMarker = new maplibregl.Marker({
        element: el,
        anchor: 'bottom',
        offset: [0, VESSEL_LABEL_OFFSET_Y],
      })
        .setLngLat(endpoint)
        .addTo(this.map);
    }

    const el = this.cogLabelMarker.getElement();
    if (el.textContent !== text) {
      el.textContent = text;
    }
    this.cogLabelMarker.setLngLat(endpoint);
  }

  private updateHeadingLabel(endpoint: [number, number], headingDeg: number): void {
    if (!this.map) return;
    if (!Number.isFinite(endpoint[0]) || !Number.isFinite(endpoint[1])) {
      this.headingLabelMarker?.remove();
      this.headingLabelMarker = null;
      return;
    }

    const text = `HDG ${headingDeg.toFixed(0).padStart(3, '0')}°`;

    if (!this.headingLabelMarker) {
      const el = labelElement('#0ea5e9');
      this.headingLabelMarker = new maplibregl.Marker({
        element: el,
        anchor: 'bottom',
        offset: [0, VESSEL_LABEL_OFFSET_Y],
      })
        .setLngLat(endpoint)
        .addTo(this.map);
    }

    const el = this.headingLabelMarker.getElement();
    if (el.textContent !== text) {
      el.textContent = text;
    }
    this.headingLabelMarker.setLngLat(endpoint);
  }

  private updateApparentWindLabel(
    wind: WindMapUpdate,
    endpoint: [number, number],
    color: string,
  ): void {
    if (!this.map) return;
    if (!Number.isFinite(endpoint[0]) || !Number.isFinite(endpoint[1])) {
      this.apparentWindLabelMarker?.remove();
      this.apparentWindLabelMarker = null;
      return;
    }

    const speedKnots = wind.speedMps * 1.943844;
    const gustKnots = wind.gustMps === null ? null : wind.gustMps * 1.943844;
    const parts: string[] = [
      `AWA ${wind.directionDeg.toFixed(0).padStart(3, '0')}° · ${speedKnots.toFixed(1)} kn`,
    ];
    if (gustKnots !== null && gustKnots > speedKnots + 0.2) {
      parts.push(`G ${gustKnots.toFixed(1)}`);
    }
    const text = parts.join(' · ');

    if (!this.apparentWindLabelMarker) {
      const el = labelElement(color);
      this.apparentWindLabelMarker = new maplibregl.Marker({
        element: el,
        anchor: 'bottom',
        offset: [0, VESSEL_LABEL_OFFSET_Y],
      })
        .setLngLat(endpoint)
        .addTo(this.map);
    }

    const el = this.apparentWindLabelMarker.getElement();
    if (el.textContent !== text) {
      el.textContent = text;
    }
    if (el.style.borderColor !== color) {
      el.style.borderColor = color;
    }
    this.apparentWindLabelMarker.setLngLat(endpoint);
  }

  // ── COG Time Ticks ──────────────────────────────────────────────────────

  private updateCogTimeTicks(ticks: { label: string; coords: [number, number] }[]): void {
    this.clearCogTimeTicks();
    if (!this.map || ticks.length === 0) return;

    // Batch all marker creation into a single DocumentFragment to minimize reflows,
    // then add to map in one go. This prevents [Violation] Forced reflow.
    const fragment = document.createDocumentFragment();
    const markerConfigs: { element: HTMLElement; coords: [number, number] }[] = [];

    for (const tick of ticks) {
      if (!Number.isFinite(tick.coords[0]) || !Number.isFinite(tick.coords[1])) continue;
      const el = document.createElement('div');
      el.style.padding = '1px 5px';
      el.style.borderRadius = '3px';
      el.style.background = 'rgba(2, 15, 23, 0.85)';
      el.style.border = '1px solid rgba(245, 158, 11, 0.5)';
      el.style.color = '#f59e0b';
      el.style.font = '600 9px/1.3 system-ui, sans-serif';
      el.style.whiteSpace = 'nowrap';
      el.style.pointerEvents = 'none';
      el.textContent = tick.label;
      fragment.appendChild(el);
      markerConfigs.push({ element: el, coords: tick.coords });
    }

    // Append fragment to a hidden container to force single layout calculation,
    // then move elements to markers.
    const tempContainer = document.createElement('div');
    tempContainer.style.position = 'absolute';
    tempContainer.style.visibility = 'hidden';
    tempContainer.appendChild(fragment);
    document.body.appendChild(tempContainer);

    // Force layout once for all elements
    void tempContainer.offsetHeight;

    // Now create markers with laid-out elements
    for (const config of markerConfigs) {
      const marker = new maplibregl.Marker({ element: config.element, anchor: 'center' })
        .setLngLat(config.coords)
        .addTo(this.map!);
      this.cogTimeTickMarkers.push(marker);
    }

    document.body.removeChild(tempContainer);
  }

  private clearCogTimeTicks(): void {
    for (const m of this.cogTimeTickMarkers) m.remove();
    this.cogTimeTickMarkers = [];
  }

  private clearHeadingTimeTicks(): void {
    // future: heading time tick markers
  }

}
