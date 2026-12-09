import type * as maplibregl from 'maplibre-gl';
import type { FeatureCollection, Point } from 'geojson';
import {
  VESSEL_SOURCE_ID,
  VESSEL_HALO_LAYER_ID,
  TRACK_SOURCE_ID,
  TRACK_LAYER_ID,
  VECTOR_SOURCE_ID,
  VECTOR_LAYER_ID,
  HEADING_LINE_SOURCE_ID,
  HEADING_LINE_LAYER_ID,
  LAYLINES_SOURCE_ID,
  LAYLINES_LAYER_ID,
  WAYPOINT_SOURCE_ID,
  WAYPOINT_LAYER_ID,
  TIDE_STATIONS_SOURCE_ID,
  TIDE_STATIONS_LAYER_ID,
  TIDE_STATIONS_LABEL_LAYER_ID,
  WEATHER_ROUTE_SOURCE_ID,
  WEATHER_ROUTE_ISOCHRONE_LAYER_ID,
  WEATHER_ROUTE_LAYER_ID,
  ROUTE_SOURCE_ID,
  ROUTE_LAYER_ID,
  ROUTE_HANDLE_LAYER_ID,
  TRUE_WIND_SOURCE_ID,
  TRUE_WIND_LAYER_ID,
  TRUE_WIND_ARROW_SOURCE_ID,
  TRUE_WIND_ARROW_LAYER_ID,
  RANGE_RINGS_SOURCE_ID,
  RANGE_RINGS_LAYER_ID,
  BEARING_LINE_SOURCE_ID,
  BEARING_LINE_LAYER_ID,
  AUTOPILOT_TARGET_SOURCE_ID,
  AUTOPILOT_TARGET_LAYER_ID,
  BENCH_ROUTE_SOURCE_ID,
  BENCH_ROUTE_LAYER_ID,
  BENCH_WAYPOINTS_SOURCE_ID,
  BENCH_WAYPOINTS_LAYER_ID,
  BENCH_WP_LABEL_LAYER_ID,
  AIS_TRACKS_SOURCE_ID,
  AIS_TRACKS_LAYER_ID,
  AIS_PREDICT_SOURCE_ID,
  AIS_PREDICT_LAYER_ID,
  CPA_LINE_SOURCE_ID,
  CPA_LINE_LAYER_ID,
  ANCHOR_SOURCE_ID,
  ANCHOR_CIRCLE_LAYER_ID,
  ANCHOR_BORDER_LAYER_ID,
  ANCHOR_CENTER_LAYER_ID,
  MEASURE_SOURCE_ID,
  MEASURE_LINE_LAYER_ID,
  MEASURE_POINTS_SOURCE_ID,
  MEASURE_POINTS_LAYER_ID,
  MEASURE_LABEL_LAYER_ID,
  SAVED_TRACKS_SOURCE_ID,
  SAVED_TRACKS_LAYER_ID,
  AREA_SELECTION_SOURCE_ID,
  AREA_SELECTION_FILL_LAYER_ID,
  AREA_SELECTION_LINE_LAYER_ID,
  AREA_SELECTION_POINTS_LAYER_ID,
  ENC_DEPTH_SOURCE_ID,
  ENC_DEPTH_SECTOR_LAYER_ID,
  ENC_DEPTH_HAZARD_LAYER_ID,
  ENC_DEPTH_HAZARD_AREA_LAYER_ID,
  EMPTY_LINE,
  EMPTY_POINTS,
} from './maplibre-layer-ids';
import { S52_COLOURS } from '../../../data-access/chart/s52-presentation';

const ROUTE_COLOUR = '#22c55e';

export function ensureAisTracksLayer(map: maplibregl.Map): void {
  if (!map.getSource(AIS_TRACKS_SOURCE_ID)) {
    map.addSource(AIS_TRACKS_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }

  if (!map.getLayer(AIS_TRACKS_LAYER_ID)) {
    map.addLayer({
      id: AIS_TRACKS_LAYER_ID,
      type: 'line',
      source: AIS_TRACKS_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': ['case', ['boolean', ['get', 'isDangerous'], false], '#ef4444', '#9ca3af'],
        'line-width': 1.5,
        'line-opacity': ['interpolate', ['linear'], ['get', 'age'], 0, 0.75, 1, 0.05],
      },
    });
  }
}

export function ensureAisPredictionsLayer(map: maplibregl.Map): void {
  if (!map.getSource(AIS_PREDICT_SOURCE_ID)) {
    map.addSource(AIS_PREDICT_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }

  if (!map.getLayer(AIS_PREDICT_LAYER_ID)) {
    map.addLayer({
      id: AIS_PREDICT_LAYER_ID,
      type: 'line',
      source: AIS_PREDICT_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': ['case', ['boolean', ['get', 'isDangerous'], false], '#ef4444', '#f59e0b'],
        'line-width': 1.5,
        'line-opacity': 0.6,
        'line-dasharray': [2, 3],
      },
    });
  }
}

export function ensureCpaLinesLayer(map: maplibregl.Map): void {
  if (!map.getSource(CPA_LINE_SOURCE_ID)) {
    map.addSource(CPA_LINE_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }

  if (!map.getLayer(CPA_LINE_LAYER_ID)) {
    map.addLayer({
      id: CPA_LINE_LAYER_ID,
      type: 'line',
      source: CPA_LINE_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': '#ef4444', // Red-500
        'line-width': 2,
        'line-dasharray': [2, 2], // Dashed line
        'line-opacity': 0.8,
      },
    });
  }
}

export function ensureEncDepthAdvisoryLayer(map: maplibregl.Map): void {
  if (!map.getSource(ENC_DEPTH_SOURCE_ID)) {
    map.addSource(ENC_DEPTH_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer(ENC_DEPTH_SECTOR_LAYER_ID)) {
    map.addLayer({
      id: ENC_DEPTH_SECTOR_LAYER_ID,
      type: 'fill',
      source: ENC_DEPTH_SOURCE_ID,
      filter: ['==', ['get', 'featureType'], 'sector'],
      paint: {
        // Mirrors --gb-alarm-warning / --gb-data-ok.
        'fill-color': ['case', ['boolean', ['get', 'danger'], false], '#f97316', '#22c55e'],
        'fill-opacity': ['case', ['boolean', ['get', 'danger'], false], 0.3, 0.08],
      },
    });
  }
  if (!map.getLayer(ENC_DEPTH_HAZARD_LAYER_ID)) {
    map.addLayer({
      id: ENC_DEPTH_HAZARD_LAYER_ID,
      type: 'circle',
      source: ENC_DEPTH_SOURCE_ID,
      filter: ['==', ['get', 'featureType'], 'hazard'],
      paint: {
        // Mirrors --gb-alarm-critical.
        'circle-color': '#ef4444',
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 5, 14, 11],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });
  }
  if (!map.getLayer(ENC_DEPTH_HAZARD_AREA_LAYER_ID)) {
    map.addLayer({
      id: ENC_DEPTH_HAZARD_AREA_LAYER_ID,
      type: 'line',
      source: ENC_DEPTH_SOURCE_ID,
      filter: ['==', ['get', 'featureType'], 'hazard'],
      paint: {
        // Mirrors --gb-alarm-critical.
        'line-color': '#ef4444',
        'line-width': 3,
        'line-opacity': 0.9,
      },
    });
  }
}

export function ensureMeasurementLayers(map: maplibregl.Map): void {
  // Line source
  if (!map.getSource(MEASURE_SOURCE_ID)) {
    map.addSource(MEASURE_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_LINE,
    });
  }
  // Line layer — dashed orange
  if (!map.getLayer(MEASURE_LINE_LAYER_ID)) {
    map.addLayer({
      id: MEASURE_LINE_LAYER_ID,
      type: 'line',
      source: MEASURE_SOURCE_ID,
      paint: {
        'line-color': '#f59e0b',
        'line-width': 2.5,
        'line-dasharray': [4, 3],
      },
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
    });
  }
  // Label layer — text along line midpoint
  if (!map.getLayer(MEASURE_LABEL_LAYER_ID)) {
    map.addLayer({
      id: MEASURE_LABEL_LAYER_ID,
      type: 'symbol',
      source: MEASURE_SOURCE_ID,
      layout: {
        'symbol-placement': 'line-center',
        'text-field': ['get', 'label'],
        'text-size': 13,
        'text-font': ['Noto Sans Regular'],
        'text-offset': [0, -1],
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': '#f59e0b',
        'text-halo-color': 'rgba(0,0,0,0.8)',
        'text-halo-width': 2,
      },
    });
  }

  // Points source
  if (!map.getSource(MEASURE_POINTS_SOURCE_ID)) {
    map.addSource(MEASURE_POINTS_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_POINTS,
    });
  }
  // Points layer — circle markers
  if (!map.getLayer(MEASURE_POINTS_LAYER_ID)) {
    map.addLayer({
      id: MEASURE_POINTS_LAYER_ID,
      type: 'circle',
      source: MEASURE_POINTS_SOURCE_ID,
      paint: {
        'circle-radius': 5,
        'circle-color': '#f59e0b',
        'circle-stroke-color': '#000',
        'circle-stroke-width': 1.5,
      },
    });
  }
}

export function ensureTrackLayer(map: maplibregl.Map): void {
  if (!map) {
    return;
  }

  if (!map.getSource(TRACK_SOURCE_ID)) {
    map.addSource(TRACK_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_LINE,
    });
  }

  if (!map.getLayer(TRACK_LAYER_ID)) {
    map.addLayer({
      id: TRACK_LAYER_ID,
      type: 'line',
      source: TRACK_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': '#0ea5e9',
        'line-width': 3,
        'line-opacity': 0.7,
      },
    });
  }
}

export function ensureVectorLayer(map: maplibregl.Map): void {
  if (!map) {
    return;
  }

  if (!map.getSource(VECTOR_SOURCE_ID)) {
    map.addSource(VECTOR_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_LINE,
    });
  }

  if (!map.getLayer(VECTOR_LAYER_ID)) {
    map.addLayer({
      id: VECTOR_LAYER_ID,
      type: 'line',
      source: VECTOR_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
        visibility: 'none',
      },
      paint: {
        'line-color': '#f59e0b',
        'line-width': 3.5,
        'line-opacity': 0.95,
        'line-dasharray': [1.5, 1.5],
      },
    });
  }
}

export function ensureHeadingLineLayer(map: maplibregl.Map): void {
  if (!map) {
    return;
  }

  if (!map.getSource(HEADING_LINE_SOURCE_ID)) {
    map.addSource(HEADING_LINE_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_LINE,
    });
  }

  if (!map.getLayer(HEADING_LINE_LAYER_ID)) {
    map.addLayer({
      id: HEADING_LINE_LAYER_ID,
      type: 'line',
      source: HEADING_LINE_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
        visibility: 'none',
      },
      paint: {
        'line-color': '#0ea5e9',
        'line-width': 3.2,
        'line-opacity': 0.95,
        'line-dasharray': [4, 2],
      },
    });
  }
}

export function ensureLaylinesLayer(map: maplibregl.Map): void {
  if (!map) {
    return;
  }

  if (!map.getSource(LAYLINES_SOURCE_ID)) {
    map.addSource(LAYLINES_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_LINE,
    });
  }

  if (!map.getLayer(LAYLINES_LAYER_ID)) {
    map.addLayer({
      id: LAYLINES_LAYER_ID,
      type: 'line',
      source: LAYLINES_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
        visibility: 'none',
      },
      paint: {
        'line-color': '#a855f7',
        'line-width': 1.8,
        'line-opacity': 0.8,
        'line-dasharray': [2, 2],
      },
    });
  }
}

export function ensureTrueWindLayer(map: maplibregl.Map): void {
  if (!map) {
    return;
  }

  if (!map.getSource(TRUE_WIND_SOURCE_ID)) {
    map.addSource(TRUE_WIND_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_LINE,
    });
  }

  if (!map.getLayer(TRUE_WIND_LAYER_ID)) {
    map.addLayer({
      id: TRUE_WIND_LAYER_ID,
      type: 'line',
      source: TRUE_WIND_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
        visibility: 'none',
      },
      paint: {
        'line-color': ['coalesce', ['get', 'color'], '#10b981'],
        'line-width': 4,
        'line-opacity': 0.92,
      },
    });
  }

  if (!map.getLayer(VESSEL_HALO_LAYER_ID)) {
    map.addLayer({
      id: VESSEL_HALO_LAYER_ID,
      type: 'circle',
      source: VESSEL_SOURCE_ID,
      paint: {
        'circle-radius': ['match', ['get', 'state'], 'no-fix', 16, 'stale', 13, 11],
        'circle-color': [
          'case',
          ['boolean', ['get', 'shallowAlarm'], false],
          '#ef4444',
          ['match', ['get', 'state'], 'no-fix', '#ef4444', 'stale', '#eab308', '#0ea5e9'],
        ],
        'circle-opacity': ['case', ['boolean', ['get', 'shallowAlarm'], false], 0.58, 0.32],
        'circle-stroke-color': [
          'match',
          ['get', 'state'],
          'no-fix',
          '#fecaca',
          'stale',
          '#fef08a',
          '#e0f2fe',
        ],
        'circle-stroke-width': 3,
      },
    });
  }

  if (!map.getSource(TRUE_WIND_ARROW_SOURCE_ID)) {
    map.addSource(TRUE_WIND_ARROW_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_POINTS,
    });
  }

  if (!map.getLayer(TRUE_WIND_ARROW_LAYER_ID)) {
    map.addLayer({
      id: TRUE_WIND_ARROW_LAYER_ID,
      type: 'symbol',
      source: TRUE_WIND_ARROW_SOURCE_ID,
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-size': 0.9,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-rotation-alignment': 'map',
        'icon-rotate': ['get', 'direction'],
        visibility: 'none',
      },
    });
  }
}

/** Tide stations: S-52 magenta ring, filled when it is the station shown in Weather & sea. */
export function ensureTideStationLayers(map: maplibregl.Map): void {
  if (!map.getSource(TIDE_STATIONS_SOURCE_ID)) {
    map.addSource(TIDE_STATIONS_SOURCE_ID, { type: 'geojson', data: EMPTY_POINTS });
  }
  if (!map.getLayer(TIDE_STATIONS_LAYER_ID)) {
    map.addLayer({
      id: TIDE_STATIONS_LAYER_ID,
      type: 'circle',
      source: TIDE_STATIONS_SOURCE_ID,
      paint: {
        'circle-radius': 6,
        'circle-color': ['case', ['boolean', ['get', 'selected'], false], S52_COLOURS.day.CHMGD, S52_COLOURS.day.CHWHT],
        'circle-stroke-color': S52_COLOURS.day.CHMGD,
        'circle-stroke-width': 2,
      },
    });
  }
  if (!map.getLayer(TIDE_STATIONS_LABEL_LAYER_ID)) {
    map.addLayer({
      id: TIDE_STATIONS_LABEL_LAYER_ID,
      type: 'symbol',
      source: TIDE_STATIONS_SOURCE_ID,
      minzoom: 8,
      layout: {
        'text-field': ['get', 'name'],
        'text-size': 11,
        'text-font': ['Noto Sans Regular'],
        'text-offset': [0, 1.2],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': S52_COLOURS.day.CHMGD,
        'text-halo-color': S52_COLOURS.day.CHWHT,
        'text-halo-width': 1.5,
      },
    });
  }
}

/** Weather routing result: features with kind 'isochrone' (thin) and 'route' (the optimal track). */
export function ensureWeatherRouteLayers(map: maplibregl.Map): void {
  if (!map.getSource(WEATHER_ROUTE_SOURCE_ID)) {
    map.addSource(WEATHER_ROUTE_SOURCE_ID, { type: 'geojson', data: EMPTY_LINE });
  }
  if (!map.getLayer(WEATHER_ROUTE_ISOCHRONE_LAYER_ID)) {
    map.addLayer({
      id: WEATHER_ROUTE_ISOCHRONE_LAYER_ID,
      type: 'line',
      source: WEATHER_ROUTE_SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'isochrone'],
      paint: { 'line-color': S52_COLOURS.day.CHMGF, 'line-width': 1, 'line-opacity': 0.7 },
    });
  }
  if (!map.getLayer(WEATHER_ROUTE_LAYER_ID)) {
    map.addLayer({
      id: WEATHER_ROUTE_LAYER_ID,
      type: 'line',
      source: WEATHER_ROUTE_SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'route'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': S52_COLOURS.day.CHMGD, 'line-width': 3, 'line-dasharray': [2, 1] },
    });
  }
}

export function ensureWaypointsLayer(map: maplibregl.Map): void {
  if (!map) {
    return;
  }

  if (!map.getSource(WAYPOINT_SOURCE_ID)) {
    map.addSource(WAYPOINT_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_POINTS,
    });
  }

  if (!map.getLayer(WAYPOINT_LAYER_ID)) {
    map.addLayer({
      id: WAYPOINT_LAYER_ID,
      type: 'circle',
      source: WAYPOINT_SOURCE_ID,
      paint: {
        'circle-radius': 6,
        'circle-color': ['case', ['boolean', ['get', 'active'], false], '#0b7dbd', '#ffffff'],
        'circle-stroke-color': ROUTE_COLOUR,
        'circle-stroke-width': 2,
      },
    });
  }
}

export function ensureRouteLayer(map: maplibregl.Map): void {
  if (!map) {
    return;
  }

  if (!map.getSource(ROUTE_SOURCE_ID)) {
    map.addSource(ROUTE_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_LINE,
    });
  }

  if (!map.getLayer(ROUTE_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_LAYER_ID,
      type: 'line',
      source: ROUTE_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        // A leg the ENC check found unsafe takes the S-52 isolated-danger magenta.
        'line-color': ['case', ['boolean', ['get', 'unsafe'], false], S52_COLOURS.day.ISDNG, ROUTE_COLOUR],
        'line-width': 2,
        'line-opacity': 0.85,
        'line-dasharray': [2, 1.2],
      },
    });
  }

  // Drag a leg's midpoint to insert a waypoint there.
  if (!map.getLayer(ROUTE_HANDLE_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_HANDLE_LAYER_ID,
      type: 'circle',
      source: ROUTE_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': 4,
        'circle-color': ROUTE_COLOUR,
        'circle-opacity': 0.55,
        'circle-stroke-color': ROUTE_COLOUR,
        'circle-stroke-width': 1,
      },
    });
  }
}

export function ensureSavedTracksLayer(map: maplibregl.Map): void {
  if (!map) {
    return;
  }
  if (!map.getSource(SAVED_TRACKS_SOURCE_ID)) {
    map.addSource(SAVED_TRACKS_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_LINE,
    });
  }
  if (!map.getLayer(SAVED_TRACKS_LAYER_ID)) {
    map.addLayer({
      id: SAVED_TRACKS_LAYER_ID,
      type: 'line',
      source: SAVED_TRACKS_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': '#a78bfa', // --gb-violet — saved tracks
        'line-width': 2,
        'line-opacity': 0.8,
        'line-dasharray': [4, 3],
      },
    });
  }
}

export function ensureRangeRingsLayer(map: maplibregl.Map): void {
  if (!map) {
    return;
  }

  if (!map.getSource(RANGE_RINGS_SOURCE_ID)) {
    map.addSource(RANGE_RINGS_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }

  if (!map.getLayer(RANGE_RINGS_LAYER_ID)) {
    map.addLayer({
      id: RANGE_RINGS_LAYER_ID,
      type: 'line',
      source: RANGE_RINGS_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': '#e11d48', // distinct red
        'line-width': 1.5,
        'line-opacity': 0.6,
        'line-dasharray': [2, 2],
      },
    });
  }
}

export function ensureBearingLineLayer(map: maplibregl.Map): void {
  if (!map) {
    return;
  }

  if (!map.getSource(BEARING_LINE_SOURCE_ID)) {
    map.addSource(BEARING_LINE_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_LINE,
    });
  }

  if (!map.getLayer(BEARING_LINE_LAYER_ID)) {
    map.addLayer({
      id: BEARING_LINE_LAYER_ID,
      type: 'line',
      source: BEARING_LINE_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': '#f59e0b', // amber-500
        'line-width': 2,
        'line-opacity': 0.8,
        'line-dasharray': [3, 3],
      },
    });
  }
}

export function ensureAutopilotTargetLayer(map: maplibregl.Map): void {
  if (!map) {
    return;
  }

  if (!map.getSource(AUTOPILOT_TARGET_SOURCE_ID)) {
    map.addSource(AUTOPILOT_TARGET_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_LINE,
    });
  }

  if (!map.getLayer(AUTOPILOT_TARGET_LAYER_ID)) {
    map.addLayer({
      id: AUTOPILOT_TARGET_LAYER_ID,
      type: 'line',
      source: AUTOPILOT_TARGET_SOURCE_ID,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': '#00e676', // gb-data-good green — autopilot is steering here
        'line-width': 3,
        'line-opacity': 0.9,
        'line-dasharray': [2, 1.5],
      },
    });
  }
}

export function ensureBenchRouteLayers(map: maplibregl.Map): void {
  if (!map.getSource(BENCH_ROUTE_SOURCE_ID)) {
    map.addSource(BENCH_ROUTE_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_LINE,
    });
  }
  if (!map.getLayer(BENCH_ROUTE_LAYER_ID)) {
    map.addLayer({
      id: BENCH_ROUTE_LAYER_ID,
      type: 'line',
      source: BENCH_ROUTE_SOURCE_ID,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': [
          'case',
          ['boolean', ['get', 'active'], false],
          '#00e676',
          'rgba(255,255,255,0.35)',
        ],
        'line-width': ['case', ['boolean', ['get', 'active'], false], 3, 1.5],
        'line-dasharray': [3, 2],
        'line-opacity': 0.9,
      },
    });
  }

  if (!map.getSource(BENCH_WAYPOINTS_SOURCE_ID)) {
    map.addSource(BENCH_WAYPOINTS_SOURCE_ID, {
      type: 'geojson',
      data: EMPTY_POINTS,
    });
  }
  if (!map.getLayer(BENCH_WAYPOINTS_LAYER_ID)) {
    map.addLayer({
      id: BENCH_WAYPOINTS_LAYER_ID,
      type: 'circle',
      source: BENCH_WAYPOINTS_SOURCE_ID,
      paint: {
        'circle-radius': ['case', ['boolean', ['get', 'active'], false], 7, 5],
        'circle-color': [
          'case',
          ['boolean', ['get', 'completed'], false],
          'rgba(255,255,255,0.25)',
          ['boolean', ['get', 'active'], false],
          '#00e676',
          '#ffffff',
        ],
        'circle-stroke-color': '#00e676',
        'circle-stroke-width': 2,
      },
    });
  }
  if (!map.getLayer(BENCH_WP_LABEL_LAYER_ID)) {
    map.addLayer({
      id: BENCH_WP_LABEL_LAYER_ID,
      type: 'symbol',
      source: BENCH_WAYPOINTS_SOURCE_ID,
      layout: {
        'text-field': ['get', 'label'],
        'text-size': 11,
        'text-offset': [0, 1.4],
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': '#e2e8f0',
        'text-halo-color': '#0f172a',
        'text-halo-width': 1,
      },
    });
  }
}

export function ensureAnchorLayers(map: maplibregl.Map): void {
  // Circle fill source + layer
  if (!map.getSource(ANCHOR_SOURCE_ID)) {
    map.addSource(ANCHOR_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer(ANCHOR_CIRCLE_LAYER_ID)) {
    map.addLayer({
      id: ANCHOR_CIRCLE_LAYER_ID,
      type: 'fill',
      source: ANCHOR_SOURCE_ID,
      paint: {
        'fill-color': '#4a90d9',
        'fill-opacity': 0.12,
      },
    });
  }
  if (!map.getLayer(ANCHOR_BORDER_LAYER_ID)) {
    map.addLayer({
      id: ANCHOR_BORDER_LAYER_ID,
      type: 'line',
      source: ANCHOR_SOURCE_ID,
      paint: {
        'line-color': '#4a90d9',
        'line-width': 2,
        'line-opacity': 0.5,
        'line-dasharray': [4, 4],
      },
    });
  }

  // Anchor center point source + layer
  const centerSourceId = ANCHOR_CENTER_LAYER_ID + '-src';
  if (!map.getSource(centerSourceId)) {
    map.addSource(centerSourceId, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] } as FeatureCollection<Point>,
    });
  }
  if (!map.getLayer(ANCHOR_CENTER_LAYER_ID)) {
    map.addLayer({
      id: ANCHOR_CENTER_LAYER_ID,
      type: 'circle',
      source: centerSourceId,
      paint: {
        'circle-radius': 6,
        'circle-color': '#4a90d9',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });
  }
}

export function ensureAreaSelectionLayers(map: maplibregl.Map): void {
  if (!map || !map.isStyleLoaded()) return;
  if (!map.getSource(AREA_SELECTION_SOURCE_ID)) {
    map.addSource(AREA_SELECTION_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer(AREA_SELECTION_FILL_LAYER_ID)) {
    map.addLayer({
      id: AREA_SELECTION_FILL_LAYER_ID,
      type: 'fill',
      source: AREA_SELECTION_SOURCE_ID,
      filter: ['==', '$type', 'Polygon'],
      paint: {
        'fill-color': '#38bdf8', // Mirrors --gb-tick-reference for WebGL.
        'fill-opacity': 0.18,
      },
    });
  }
  if (!map.getLayer(AREA_SELECTION_LINE_LAYER_ID)) {
    map.addLayer({
      id: AREA_SELECTION_LINE_LAYER_ID,
      type: 'line',
      source: AREA_SELECTION_SOURCE_ID,
      filter: ['in', '$type', 'Polygon', 'LineString'],
      paint: {
        'line-color': '#38bdf8', // Mirrors --gb-tick-reference for WebGL.
        'line-width': 2.5,
        'line-dasharray': [2, 1],
      },
    });
  }
  if (!map.getLayer(AREA_SELECTION_POINTS_LAYER_ID)) {
    map.addLayer({
      id: AREA_SELECTION_POINTS_LAYER_ID,
      type: 'circle',
      source: AREA_SELECTION_SOURCE_ID,
      filter: ['==', '$type', 'Point'],
      paint: {
        'circle-radius': 6,
        'circle-color': '#0b1220', // Mirrors --gb-bg-canvas for WebGL.
        'circle-stroke-color': '#38bdf8', // Mirrors --gb-tick-reference for WebGL.
        'circle-stroke-width': 3,
      },
    });
  }
}
