export type ChartFixState = 'no-fix' | 'fix' | 'stale';

export type MapOrientation = 'north-up' | 'course-up';

export interface ChartPosition {
  lat: number;
  lon: number;
}

export interface ChartHudRow {
  labelKey: string;
  value: string;
  unit: string;
}

export interface ChartCanvasVm {
  fixState: ChartFixState;
  hasFix: boolean;
  center: ChartPosition;
  statusLabelKey: string;
  centerLabel: string;
}

export interface ChartHudVm {
  fixState: ChartFixState;
  statusLabelKey: string;
  ageSeconds: number | null;
  latLabel: string;
  lonLabel: string;
  rows: ChartHudRow[];
  canToggleAutopilot?: boolean; 
}

export interface ChartControlsVm {
  autoCenter: boolean;
  showTrack: boolean;
  showVector: boolean;
  showTrueWind: boolean;
  showRangeRings: boolean;
  showOpenSeaMap: boolean;
  showAisTracks: boolean;
  rangeRingIntervals: number[];
  canCenter: boolean;
  sourceId: string;
  showAisTargets: boolean;
  showAisLabels: boolean;
  showCpaLines: boolean;
  chartEngineOnline: boolean;
  chartEngineStatus: ChartEngineStatus;
  chartEngineMessage: string;
  chartSources: ChartSourceOptionVm[];
  baseChartSources: ChartSourceOptionVm[];
  localChartSources: ChartSourceOptionVm[];
  chartJobs: ChartImportJobVm[];
  mapErrors: ChartMapErrorVm[];
}

export type ChartImportKind = 'mbtiles' | 'raster' | 's57';
export type ChartEngineStatus = 'unknown' | 'checking' | 'starting' | 'online' | 'offline' | 'error';

export interface ChartSourceOptionVm {
  id: string;
  label: string;
  kind: 'raster' | 'vector' | 'bathymetry';
  description?: string;
  /** Usable right now where the boat is; the others can still be picked, except with missing tiles. */
  available: boolean;
  availability: 'available' | 'needs-engine' | 'out-of-coverage' | 'missing-tiles';
  reason?: string;
  local: boolean;
  offline: boolean;
  category: 'base' | 'local';
  bounds?: [number, number, number, number];
  minZoom?: number;
  maxZoom?: number;
  attribution?: string;
}

export interface ChartImportJobVm {
  id: string;
  kind: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  chartId: string;
  label: string;
  progress?: { stage: 'downloading' | 'converting'; done?: number; total?: number };
  error?: string;
}

export interface ChartMapErrorVm {
  id: string;
  message: string;
  sourceId?: string;
  timestamp: number;
}

export interface ChartImportRequestVm {
  kind: ChartImportKind;
  file: File;
  id: string;
  label: string;
}

export interface ChartWaypointVm {
  id: string;
  name: string;
  lat: number;
  lon: number;
  createdAt: number;
  positionLabel: string;
}

export interface ChartWaypointListVm {
  waypoints: Array<ChartWaypointVm & { inRoute: boolean }>;
  activeId: string | null;
}

export type ChartDataQuality = 'good' | 'warn' | 'stale' | 'missing';

export interface TopBarMetricVm {
  value: number | null;
  formatted: string;
  quality: ChartDataQuality;
}

export interface TopBarPositionVm {
  lat: string;
  lon: string;
  quality: ChartDataQuality;
}

export interface TopBarActiveRouteVm {
  name: string;
  nextWaypointName: string;
  dtwNm: number;
  btwDeg: number;
  xteNm: number;
  vmgKnots: number | null;
  eta: string;
  ttg: string;
}

export interface ChartTopBarVm {
  sog: TopBarMetricVm;
  cog: TopBarMetricVm;
  hdg: TopBarMetricVm;
  position: TopBarPositionVm;
  utcTime: string;
  localTime: string;
  signalKConnected: boolean;
  signalKQuality: 'online' | 'degraded' | 'offline';
  activeRoute: TopBarActiveRouteVm | null;
}

export type ChartLeftPanelTab = 'layers' | 'catalog' | 'ais' | 'waypoints' | 'routes';

export interface ChartRouteLegVm {
  from: string;
  to: string;
  bearingDeg: number;
  distanceNm: number;
  eta: string;
  /** ENC check of this leg's corridor; null until checked or without ENC coverage. */
  encStatus: 'safe' | 'unsafe' | 'incomplete' | null;
  minDepthM: number | null;
  /** Forecast at the middle of the leg when it is sailed; null while loading or without data. */
  weather: import('../services/route-plan').LegWeather | null;
}

export interface ChartRouteListItemVm {
  id: string;
  name: string;
  waypointCount: number;
  totalDistanceNm: number;
  isActive: boolean;
  estimatedDuration: string;
  encCheck: 'pending' | 'unavailable' | 'done';
  safetyDepthM: number | null;
  /** Speed the ETAs use, and whether it is the live SOG or the planned speed. */
  speedKnots: number;
  usingSog: boolean;
  /** Planned departure (ISO), null = now. */
  departure: string | null;
  legs: ChartRouteLegVm[];
}

export interface ChartRoutesPanelVm {
  routes: ChartRouteListItemVm[];
}
