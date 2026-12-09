// Dusk: dark surfaces at full contrast, for twilight; night keeps the darkest, dimmest palette.
export type ThemeMode = 'day' | 'dusk' | 'night';
export const THEME_CYCLE: readonly ThemeMode[] = ['day', 'dusk', 'night'];

/** The theme the toggle switches to next: day → dusk → night → day. */
export const nextTheme = (theme: ThemeMode): ThemeMode =>
  THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length] ?? 'day';
export type SpeedUnit = 'kn' | 'm/s' | 'km/h';
export type DepthUnit = 'm' | 'ft';

export interface UnitPreferences {
  speed: SpeedUnit;
  depth: DepthUnit;
}

export interface ChartPreferences {
  autoCenter: boolean;
  trackLengthMinutes: number;
  source: 'signalk' | 'mock';
  mapSourceId: string;
}

export interface UserPreferences {
  version: number;
  theme: ThemeMode;
  units: UnitPreferences;
  chart: ChartPreferences;
  shallowThreshold: number;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  version: 1,
  theme: 'night', // Glass Bridge default: preserves night vision

  units: {
    speed: 'kn',
    depth: 'm',
  },
  chart: {
    autoCenter: true,
    trackLengthMinutes: 60,
    source: 'signalk',
    mapSourceId: 'osm-raster',
  },
  shallowThreshold: 3.0,
};
