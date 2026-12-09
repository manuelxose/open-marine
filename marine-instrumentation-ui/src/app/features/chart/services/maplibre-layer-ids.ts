import { OSM_TILES } from '../../../data-access/chart/chart-engine-urls';
import type { FeatureCollection, LineString, Point } from 'geojson';

import type * as maplibregl from 'maplibre-gl';
import { getAisVesselIconId } from '../../../core/models/chart-vessel-types';

export const DEFAULT_STYLE: maplibregl.StyleSpecification = {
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
};

export const VESSEL_ICON_ID = 'chart-vessel-icon';
export const VESSEL_ICON_STALE_ID = 'chart-vessel-icon-stale';
export const VESSEL_ICON_NO_FIX_ID = 'chart-vessel-icon-no-fix';

export const VESSEL_SOURCE_ID = 'chart-vessel-source';
export const VESSEL_HALO_LAYER_ID = 'chart-vessel-halo-layer';
export const VESSEL_LAYER_ID = 'chart-vessel-layer';
export const TRACK_SOURCE_ID = 'chart-track-source';
export const TRACK_LAYER_ID = 'chart-track-layer';
export const VECTOR_SOURCE_ID = 'chart-vector-source';
export const VECTOR_LAYER_ID = 'chart-vector-layer';
export const HEADING_LINE_SOURCE_ID = 'chart-heading-line-source';
export const HEADING_LINE_LAYER_ID = 'chart-heading-line-layer';
export const LAYLINES_SOURCE_ID = 'chart-laylines-source';
export const LAYLINES_LAYER_ID = 'chart-laylines-layer';
export const WAYPOINT_SOURCE_ID = 'chart-waypoints-source';
export const WAYPOINT_LAYER_ID = 'chart-waypoints-layer';
export const ROUTE_SOURCE_ID = 'chart-route-source';
export const ROUTE_LAYER_ID = 'chart-route-layer';
export const ROUTE_HANDLE_LAYER_ID = 'chart-route-handle-layer';
export const TRUE_WIND_SOURCE_ID = 'chart-true-wind-source';
export const TRUE_WIND_LAYER_ID = 'chart-true-wind-layer';
export const TRUE_WIND_ARROW_SOURCE_ID = 'chart-true-wind-arrow-source';
export const TRUE_WIND_ARROW_LAYER_ID = 'chart-true-wind-arrow-layer';
export const TRUE_WIND_ARROW_LIGHT_ID = 'chart-wind-arrow-light';
export const TRUE_WIND_ARROW_MODERATE_ID = 'chart-wind-arrow-moderate';
export const TRUE_WIND_ARROW_STRONG_ID = 'chart-wind-arrow-strong';
export const APPARENT_WIND_ARROW_ID = 'chart-wind-arrow-apparent';
export const WIND_BARB_SPEEDS = Array.from({ length: 21 }, (_, index) => index * 5);
export const windBarbIconId = (speedKnots: number): string => `chart-weather-wind-barb-${speedKnots}`;
export const WAVE_ICON_LOW_ID = 'chart-wave-low';
export const WAVE_ICON_MODERATE_ID = 'chart-wave-moderate';
export const WAVE_ICON_HIGH_ID = 'chart-wave-high';
export const APPARENT_WIND_COLOR = '#38bdf8';
export const RANGE_RINGS_SOURCE_ID = 'chart-range-rings-source';
export const RANGE_RINGS_LAYER_ID = 'chart-range-rings-layer';
export const BEARING_LINE_SOURCE_ID = 'chart-bearing-line-source';
export const BEARING_LINE_LAYER_ID = 'chart-bearing-line-layer';
export const AUTOPILOT_TARGET_SOURCE_ID = 'chart-autopilot-target-source';
export const AUTOPILOT_TARGET_LAYER_ID = 'chart-autopilot-target-layer';
export const BENCH_ROUTE_SOURCE_ID = 'chart-bench-route-source';
export const BENCH_ROUTE_LAYER_ID = 'chart-bench-route-layer';
export const BENCH_WAYPOINTS_SOURCE_ID = 'chart-bench-waypoints-source';
export const BENCH_WAYPOINTS_LAYER_ID = 'chart-bench-waypoints-layer';
export const BENCH_WP_LABEL_LAYER_ID = 'chart-bench-wp-label-layer';
export const AIS_SOURCE_ID = 'chart-ais-source';
export const AIS_LAYER_ID = 'chart-ais-layer';
export const AIS_FALLBACK_ICON_ID = getAisVesselIconId('other');
export const AIS_TRACKS_SOURCE_ID = 'chart-ais-tracks-source';
export const AIS_TRACKS_LAYER_ID = 'chart-ais-tracks-layer';
export const AIS_PREDICT_SOURCE_ID = 'chart-ais-predict-source';
export const AIS_PREDICT_LAYER_ID = 'chart-ais-predict-layer';
export const CPA_LINE_SOURCE_ID = 'chart-cpa-line-source';
export const CPA_LINE_LAYER_ID = 'chart-cpa-line-layer';
export const ANCHOR_SOURCE_ID = 'chart-anchor-source';
export const ANCHOR_CIRCLE_LAYER_ID = 'chart-anchor-circle';
export const ANCHOR_BORDER_LAYER_ID = 'chart-anchor-border';
export const ANCHOR_CENTER_LAYER_ID = 'chart-anchor-center';
export const OPENSEAMAP_SOURCE_ID = 'openseamap-overlay';
export const OPENSEAMAP_LAYER_ID = 'openseamap-overlay-layer';
export const MEASURE_SOURCE_ID = 'chart-measure-source';
export const MEASURE_LINE_LAYER_ID = 'chart-measure-line';
export const MEASURE_POINTS_SOURCE_ID = 'chart-measure-points-source';
export const MEASURE_POINTS_LAYER_ID = 'chart-measure-points';
export const MEASURE_LABEL_LAYER_ID = 'chart-measure-label';
export const SAVED_TRACKS_SOURCE_ID = 'chart-saved-tracks-source';
export const SAVED_TRACKS_LAYER_ID = 'chart-saved-tracks-layer';
export const AREA_SELECTION_SOURCE_ID = 'chart-area-selection-source';
export const AREA_SELECTION_FILL_LAYER_ID = 'chart-area-selection-fill';
export const AREA_SELECTION_LINE_LAYER_ID = 'chart-area-selection-line';
export const AREA_SELECTION_POINTS_LAYER_ID = 'chart-area-selection-points';
export const ENC_DEPTH_SOURCE_ID = 'chart-enc-depth-advisory-source';
export const ENC_DEPTH_SECTOR_LAYER_ID = 'chart-enc-depth-advisory-sector';
export const ENC_DEPTH_HAZARD_LAYER_ID = 'chart-enc-depth-advisory-hazards';
export const ENC_DEPTH_HAZARD_AREA_LAYER_ID = 'chart-enc-depth-advisory-hazard-areas';

export const EMPTY_POINTS: FeatureCollection<Point> = {
  type: 'FeatureCollection',
  features: [],
};

export const EMPTY_LINE: FeatureCollection<LineString> = {
  type: 'FeatureCollection',
  features: [],
};
export const TIDE_STATIONS_SOURCE_ID = 'chart-tide-stations-source';
export const TIDE_STATIONS_LAYER_ID = 'chart-tide-stations-layer';
export const TIDE_STATIONS_LABEL_LAYER_ID = 'chart-tide-stations-label';
export const WEATHER_ROUTE_SOURCE_ID = 'chart-weather-route-source';
export const WEATHER_ROUTE_ISOCHRONE_LAYER_ID = 'chart-weather-route-isochrones';
export const WEATHER_ROUTE_LAYER_ID = 'chart-weather-route-line';
