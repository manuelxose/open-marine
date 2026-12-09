import { PATHS } from '@omi/marine-data-contract';

// ── Types ─────────────────────────────────────────────────────────────

export type InstrumentCategoryId =
  | 'navigation'
  | 'wind'
  | 'depth'
  | 'environment'
  | 'electrical'
  | 'engine'
  | 'performance'
  | 'autopilot';

export type InstrumentDisplayType =
  | 'digital'
  | 'analog-circular'
  | 'analog-linear'
  | 'wind-rose';

export interface InstrumentDefinition {
  id: string;
  label: string;
  unit: string;
  path: string | null; // null = calculated value
  category: InstrumentCategoryId;
  displayType: InstrumentDisplayType;
  minValue?: number;
  maxValue?: number;
  dangerLow?: number;
  dangerHigh?: number;
  warnLow?: number;
  warnHigh?: number;
  decimals?: number;
}

// ── Category metadata ─────────────────────────────────────────────────

export interface InstrumentCategoryMeta {
  id: InstrumentCategoryId;
  label: string;
  icon: string;
}

export const INSTRUMENT_CATEGORIES: InstrumentCategoryMeta[] = [
  { id: 'navigation', label: 'Navigation', icon: 'compass' },
  { id: 'wind', label: 'Wind', icon: 'wind' },
  { id: 'depth', label: 'Depth', icon: 'anchor' },
  { id: 'environment', label: 'Environment', icon: 'thermometer' },
  { id: 'electrical', label: 'Electrical', icon: 'battery' },
  { id: 'engine', label: 'Engine', icon: 'engine' },
  { id: 'performance', label: 'Performance', icon: 'gauge' },
  { id: 'autopilot', label: 'Autopilot', icon: 'compass' },
];

// ── Full catalog ─────────────────────────────────────

export const INSTRUMENT_CATALOG: InstrumentDefinition[] = [
  // ── NAVIGATION (9) ──────────────────────────────────────────────
  {
    id: 'sog',
    label: 'Speed Over Ground',
    unit: 'kts',
    path: PATHS.navigation.speedOverGround,
    category: 'navigation',
    displayType: 'digital',
    minValue: 0,
    maxValue: 30,
    decimals: 1,
  },
  {
    id: 'cog',
    label: 'Course Over Ground',
    unit: '°',
    path: PATHS.navigation.courseOverGroundTrue,
    category: 'navigation',
    displayType: 'analog-circular',
    minValue: 0,
    maxValue: 360,
    decimals: 0,
  },
  {
    id: 'hdg_true',
    label: 'Heading True',
    unit: '°T',
    path: PATHS.navigation.headingTrue,
    category: 'navigation',
    displayType: 'analog-circular',
    minValue: 0,
    maxValue: 360,
    decimals: 0,
  },
  {
    id: 'hdg_mag',
    label: 'Heading Magnetic',
    unit: '°M',
    path: PATHS.navigation.headingMagnetic,
    category: 'navigation',
    displayType: 'analog-circular',
    minValue: 0,
    maxValue: 360,
    decimals: 0,
  },
  {
    id: 'sow',
    label: 'Speed Over Water',
    unit: 'kts',
    path: PATHS.navigation.speedThroughWater,
    category: 'navigation',
    displayType: 'digital',
    minValue: 0,
    maxValue: 30,
    decimals: 1,
  },
  {
    id: 'vmg',
    label: 'Velocity Made Good',
    unit: 'kts',
    path: PATHS.performance.velocityMadeGood,
    category: 'navigation',
    displayType: 'digital',
    decimals: 1,
  },
  {
    id: 'xte',
    label: 'Cross Track Error',
    unit: 'NM',
    path: PATHS.navigation.courseGreatCircle.crossTrackError,
    category: 'navigation',
    displayType: 'digital',
    decimals: 2,
  },
  {
    id: 'dtw',
    label: 'Distance to Waypoint',
    unit: 'NM',
    path: PATHS.navigation.courseGreatCircle.nextPoint.distance,
    category: 'navigation',
    displayType: 'digital',
    decimals: 1,
  },
  {
    id: 'btw',
    label: 'Bearing to Waypoint',
    unit: '°',
    path: PATHS.navigation.courseGreatCircle.nextPoint.bearingTrue,
    category: 'navigation',
    displayType: 'analog-circular',
    minValue: 0,
    maxValue: 360,
    decimals: 0,
  },

  // ── WIND (5) ─────────────────────────────────────────────────────
  {
    id: 'aws',
    label: 'Apparent Wind Speed',
    unit: 'kts',
    path: PATHS.environment.wind.speedApparent,
    category: 'wind',
    displayType: 'digital',
    minValue: 0,
    maxValue: 60,
    decimals: 1,
  },
  {
    id: 'awa',
    label: 'Apparent Wind Angle',
    unit: '°',
    path: PATHS.environment.wind.angleApparent,
    category: 'wind',
    displayType: 'wind-rose',
    minValue: -180,
    maxValue: 180,
    decimals: 0,
  },
  {
    id: 'tws',
    label: 'True Wind Speed',
    unit: 'kts',
    path: PATHS.environment.wind.speedTrue,
    category: 'wind',
    displayType: 'digital',
    minValue: 0,
    maxValue: 60,
    decimals: 1,
  },
  {
    id: 'twa',
    label: 'True Wind Angle',
    unit: '°',
    path: PATHS.environment.wind.angleTrueWater,
    category: 'wind',
    displayType: 'wind-rose',
    minValue: -180,
    maxValue: 180,
    decimals: 0,
  },
  {
    id: 'twd',
    label: 'True Wind Direction',
    unit: '°',
    path: PATHS.environment.wind.directionTrue,
    category: 'wind',
    displayType: 'analog-circular',
    minValue: 0,
    maxValue: 360,
    decimals: 0,
  },

  // ── DEPTH (3) ────────────────────────────────────────────────────
  {
    id: 'depth_keel',
    label: 'Depth Under Keel',
    unit: 'm',
    path: PATHS.environment.depth.belowKeel,
    category: 'depth',
    displayType: 'digital',
    minValue: 0,
    dangerLow: 1,
    warnLow: 3,
    decimals: 1,
  },
  {
    id: 'depth_transducer',
    label: 'Depth Transducer',
    unit: 'm',
    path: PATHS.environment.depth.belowTransducer,
    category: 'depth',
    displayType: 'digital',
    minValue: 0,
    dangerLow: 1,
    warnLow: 3,
    decimals: 1,
  },
  {
    id: 'depth_surface',
    label: 'Depth Surface',
    unit: 'm',
    path: PATHS.environment.depth.belowSurface,
    category: 'depth',
    displayType: 'digital',
    minValue: 0,
    decimals: 1,
  },

  // ── ENVIRONMENT (4) ──────────────────────────────────────────────
  {
    id: 'water_temp',
    label: 'Water Temperature',
    unit: '°C',
    path: PATHS.environment.water.temperature,
    category: 'environment',
    displayType: 'digital',
    decimals: 1,
  },
  {
    id: 'air_temp',
    label: 'Air Temperature',
    unit: '°C',
    path: PATHS.environment.outside.temperature,
    category: 'environment',
    displayType: 'digital',
    decimals: 1,
  },
  {
    id: 'pressure',
    label: 'Atmospheric Pressure',
    unit: 'hPa',
    path: PATHS.environment.outside.pressure,
    category: 'environment',
    displayType: 'digital',
    minValue: 950,
    maxValue: 1050,
    decimals: 1,
  },
  {
    id: 'humidity',
    label: 'Humidity',
    unit: '%',
    path: PATHS.environment.outside.humidity,
    category: 'environment',
    displayType: 'digital',
    minValue: 0,
    maxValue: 100,
    decimals: 0,
  },

  // ── ELECTRICAL (6) ───────────────────────────────────────────────
  {
    id: 'battery_v',
    label: 'Battery Voltage',
    unit: 'V',
    path: PATHS.electrical.batteries.house.voltage,
    category: 'electrical',
    displayType: 'digital',
    minValue: 10,
    maxValue: 15,
    dangerLow: 11,
    warnLow: 11.8,
    decimals: 1,
  },
  {
    id: 'battery_a',
    label: 'Battery Current',
    unit: 'A',
    path: PATHS.electrical.batteries.house.current,
    category: 'electrical',
    displayType: 'digital',
    decimals: 1,
  },
  {
    id: 'battery_soc',
    label: 'State of Charge',
    unit: '%',
    path: PATHS.electrical.batteries.house.stateOfCharge,
    category: 'electrical',
    displayType: 'analog-linear',
    minValue: 0,
    maxValue: 100,
    dangerLow: 20,
    warnLow: 40,
    decimals: 0,
  },
  {
    id: 'solar_v',
    label: 'Solar Voltage',
    unit: 'V',
    path: PATHS.electrical.solar.voltage,
    category: 'electrical',
    displayType: 'digital',
    decimals: 1,
  },
  {
    id: 'solar_a',
    label: 'Solar Current',
    unit: 'A',
    path: PATHS.electrical.solar.current,
    category: 'electrical',
    displayType: 'digital',
    decimals: 1,
  },
  {
    id: 'alternator',
    label: 'Alternator',
    unit: 'A',
    path: PATHS.electrical.batteries.alternator.current,
    category: 'electrical',
    displayType: 'digital',
    decimals: 1,
  },

  // ── ENGINE (7) ───────────────────────────────────────────────────
  {
    id: 'rpm',
    label: 'Engine RPM',
    unit: 'RPM',
    path: PATHS.propulsion.main.revolutions,
    category: 'engine',
    displayType: 'analog-circular',
    minValue: 0,
    maxValue: 4000,
    warnHigh: 3200,
    dangerHigh: 3600,
    decimals: 0,
  },
  {
    id: 'coolant_temp',
    label: 'Coolant Temp',
    unit: '°C',
    path: PATHS.propulsion.main.temperature,
    category: 'engine',
    displayType: 'digital',
    warnHigh: 90,
    dangerHigh: 100,
    decimals: 0,
  },
  {
    id: 'oil_pressure',
    label: 'Oil Pressure',
    unit: 'bar',
    path: PATHS.propulsion.main.oilPressure,
    category: 'engine',
    displayType: 'digital',
    dangerLow: 1,
    warnLow: 1.5,
    decimals: 1,
  },
  {
    id: 'fuel_level',
    label: 'Fuel Level',
    unit: '%',
    path: PATHS.tanks.fuel.level,
    category: 'engine',
    displayType: 'analog-linear',
    minValue: 0,
    maxValue: 100,
    dangerLow: 10,
    warnLow: 25,
    decimals: 0,
  },
  {
    id: 'fuel_flow',
    label: 'Fuel Flow',
    unit: 'l/h',
    path: PATHS.propulsion.main.fuelRate,
    category: 'engine',
    displayType: 'digital',
    decimals: 1,
  },
  {
    id: 'engine_hours',
    label: 'Engine Hours',
    unit: 'h',
    path: PATHS.propulsion.main.runTime,
    category: 'engine',
    displayType: 'digital',
    decimals: 0,
  },
  {
    id: 'transmission',
    label: 'Transmission',
    unit: '',
    path: PATHS.propulsion.main.transmission,
    category: 'engine',
    displayType: 'digital',
    decimals: 0,
  },

  // ── PERFORMANCE (6) ──────────────────────────────────────────────
  {
    id: 'polar_speed',
    label: 'Polar Speed',
    unit: 'kts',
    path: PATHS.performance.polarSpeed,
    category: 'performance',
    displayType: 'digital',
    decimals: 1,
  },
  {
    id: 'polar_ratio',
    label: 'Polar Ratio',
    unit: '%',
    path: PATHS.performance.polarSpeedRatio,
    category: 'performance',
    displayType: 'analog-linear',
    minValue: 0,
    maxValue: 120,
    decimals: 0,
  },
  {
    id: 'target_twa',
    label: 'Target TWA',
    unit: '°',
    path: PATHS.performance.targetTwa,
    category: 'performance',
    displayType: 'digital',
    decimals: 0,
  },
  {
    id: 'heel',
    label: 'Heel Angle',
    unit: '°',
    path: PATHS.navigation.attitude,
    category: 'performance',
    displayType: 'analog-linear',
    minValue: -45,
    maxValue: 45,
    warnHigh: 25,
    dangerHigh: 35,
    decimals: 0,
  },
  {
    id: 'pitch',
    label: 'Pitch Angle',
    unit: '°',
    path: PATHS.navigation.attitude,
    category: 'performance',
    displayType: 'analog-linear',
    minValue: -30,
    maxValue: 30,
    decimals: 0,
  },
  {
    id: 'leeway_angle',
    label: 'Leeway',
    unit: '°',
    path: PATHS.navigation.leeway,
    category: 'performance',
    displayType: 'digital',
    decimals: 0,
  },

  // ── AUTOPILOT (2) ────────────────────────────────────────────────
  {
    id: 'ap_heading',
    label: 'Autopilot Target',
    unit: '°T',
    path: PATHS.steering.autopilot.target.headingTrue,
    category: 'autopilot',
    displayType: 'analog-circular',
    minValue: 0,
    maxValue: 360,
    decimals: 0,
  },
  {
    id: 'rudder',
    label: 'Rudder Angle',
    unit: '°',
    path: PATHS.steering.rudderAngle,
    category: 'autopilot',
    displayType: 'analog-linear',
    minValue: -45,
    maxValue: 45,
    decimals: 0,
  },
];

// Every entry has a live Signal K source: no placeholder instruments that can never show data.

/**
 * Get instruments by category.
 */
export function getInstrumentsByCategory(
  category: InstrumentCategoryId,
): InstrumentDefinition[] {
  return INSTRUMENT_CATALOG.filter((i) => i.category === category);
}

/**
 * Get a single instrument by id.
 */
export function getInstrumentById(
  id: string,
): InstrumentDefinition | undefined {
  return INSTRUMENT_CATALOG.find((i) => i.id === id);
}
