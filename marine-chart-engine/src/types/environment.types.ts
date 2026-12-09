export type EnvironmentalLayerId =
  | 'bathymetry'
  | 'seaTemperature'
  | 'airTemperature'
  | 'wind'
  | 'currents'
  | 'waves'
  | 'precipitation'
  | 'clouds'
  | 'pressure';

export type EnvironmentalDataState = 'observed' | 'forecast' | 'cached' | 'stale' | 'unavailable';
export type EnvironmentalRenderKind = 'raster' | 'vector' | 'timeseries';
export type CompatibleChartKind = 'raster' | 'vector' | 'bathymetry';

export interface EnvironmentalLayerDescriptor {
  id: EnvironmentalLayerId;
  label: string;
  unit: string;
  provider: string;
  renderKind: EnvironmentalRenderKind;
  state: EnvironmentalDataState;
  available: boolean;
  attribution: string;
  minZoom: number;
  maxZoom: number;
  tileUrl?: string;
  vectorUrl?: string;
  updatedAt?: string;
  validTimes: string[];
  compatibleMapKinds: CompatibleChartKind[];
  coverage?: [number, number, number, number];
  compatibilityNote: string;
  message?: string;
}

export interface TideStation {
  /** `ihm:<port id>` or `noaa:<station id>`. */
  id: string;
  source: 'ihm' | 'noaa';
  name: string;
  latitude: number;
  longitude: number;
}

export interface TideExtreme {
  /** ISO time, UTC. */
  at: string;
  heightMeters: number;
  type: 'high' | 'low';
}

export interface TideWindow {
  station: TideStation;
  /** Heights are above this datum. */
  datum: string;
  from: string;
  to: string;
  extremes: TideExtreme[];
  /** Interpolated between extremes, every 10 minutes. */
  curve: Array<{ at: string; heightMeters: number }>;
  state: 'forecast' | 'cached' | 'stale';
  fetchedAt: string;
  attribution: string;
}
