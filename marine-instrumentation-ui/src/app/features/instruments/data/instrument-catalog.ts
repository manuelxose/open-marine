import { PATHS } from '@omi/marine-data-contract';
import type { GaugeScale } from '../../../shared/components/dials/gauge-dial.component';
import { beaufort, currentSetDrift, dewPoint } from './derived-values';

export type InstrumentCategoryId =
  | 'navigation'
  | 'route'
  | 'wind'
  | 'depth'
  | 'performance'
  | 'engine'
  | 'tanks'
  | 'electrical'
  | 'environment'
  | 'autopilot';

/**
 * digital: figure with its trend. profile: tall figure over a seabed trace. level: figure over a bar.
 * center: figure over a centre-zero scale. dial, compass and wind: round gauges.
 */
export type InstrumentDisplay = 'digital' | 'profile' | 'level' | 'center' | 'dial' | 'compass' | 'wind';

/** bearing: 3 digits. bow: 0-180 with its side. duration: h:mm. arrival: UTC clock time that many seconds ahead. */
export type InstrumentFormat = 'number' | 'bearing' | 'bow' | 'duration' | 'arrival' | 'position' | 'text';

export interface InstrumentDefinition extends Partial<GaugeScale> {
  id: string;
  label: string;
  /** Display unit. `kn` and `m` follow the user's speed and depth units. */
  unit: string;
  category: InstrumentCategoryId;
  display: InstrumentDisplay;
  /** Signal K sources. Every one must be present for the instrument to have a value. */
  paths: readonly string[];
  /** Sources that refine a computed value. They reach `compute` after `paths`, as 0 while there is no fresh data. */
  optionalPaths?: readonly string[];
  /** Combines several sources, in SI units in and out. Without it the first source is the value. */
  compute?: (values: number[]) => number | null;
  /** Field to read when the source is the attitude object. */
  attitude?: 'roll' | 'pitch';
  format?: InstrumentFormat;
  decimals?: number;
  /** Names for a negative and a positive value ("P"/"S"), shown instead of a sign. */
  sides?: readonly [string, string];
  /** Second bearing on the same dial. */
  bugPath?: string;
}

export interface InstrumentCategoryMeta {
  id: InstrumentCategoryId;
  label: string;
  icon: string;
}

export const INSTRUMENT_CATEGORIES: InstrumentCategoryMeta[] = [
  { id: 'navigation', label: 'Navigation', icon: 'compass' },
  { id: 'route', label: 'Route', icon: 'route' },
  { id: 'wind', label: 'Wind', icon: 'wind' },
  { id: 'depth', label: 'Depth', icon: 'depth' },
  { id: 'performance', label: 'Sailing', icon: 'activity' },
  { id: 'engine', label: 'Engine', icon: 'speedometer' },
  { id: 'tanks', label: 'Tanks', icon: 'layers' },
  { id: 'electrical', label: 'Electrical', icon: 'battery' },
  { id: 'environment', label: 'Environment', icon: 'thermometer' },
  { id: 'autopilot', label: 'Autopilot', icon: 'navigation' },
];

const PORT_STBD = ['P', 'S'] as const;
const CURRENT_INPUTS = [
  PATHS.navigation.speedOverGround,
  PATHS.navigation.courseOverGroundTrue,
  PATHS.navigation.speedThroughWater,
  PATHS.navigation.headingTrue,
] as const;
const WAYPOINT_TIME_INPUTS = [
  PATHS.navigation.courseGreatCircle.nextPoint.distance,
  PATHS.navigation.courseGreatCircle.nextPoint.velocityMadeGood,
] as const;
/** Below about 0.2 kn towards the mark there is no meaningful arrival time. */
const timeToWaypoint = ([distance, vmg]: number[]): number | null => (vmg! > 0.1 ? distance! / vmg! : null);
const product = ([a, b]: number[]): number => a! * b!;

/**
 * Every entry has a source on the bus or is computed from sources that are: there are no placeholders.
 * The simulator's `full-sensor` scenario publishes all of them, and a test there reads this file to check it.
 */
export const INSTRUMENT_CATALOG: InstrumentDefinition[] = [
  // Navigation
  { id: 'sog', label: 'Speed over ground', unit: 'kn', category: 'navigation', display: 'dial', paths: [PATHS.navigation.speedOverGround], min: 0, max: 16, decimals: 1 },
  { id: 'hdg_true', label: 'Heading', unit: '°T', category: 'navigation', display: 'compass', paths: [PATHS.navigation.headingTrue], bugPath: PATHS.navigation.courseOverGroundTrue, format: 'bearing' },
  { id: 'cog', label: 'Course over ground', unit: '°T', category: 'navigation', display: 'compass', paths: [PATHS.navigation.courseOverGroundTrue], format: 'bearing' },
  { id: 'sow', label: 'Speed through water', unit: 'kn', category: 'navigation', display: 'digital', paths: [PATHS.navigation.speedThroughWater], decimals: 1 },
  { id: 'hdg_mag', label: 'Magnetic heading', unit: '°M', category: 'navigation', display: 'digital', paths: [PATHS.navigation.headingMagnetic], format: 'bearing' },
  { id: 'position', label: 'Position', unit: '', category: 'navigation', display: 'digital', paths: [PATHS.navigation.position], format: 'position' },
  { id: 'variation', label: 'Magnetic variation', unit: '°', category: 'navigation', display: 'digital', paths: [PATHS.navigation.magneticVariation], sides: ['W', 'E'], decimals: 1 },
  { id: 'current_set', label: 'Current set', unit: '°T', category: 'navigation', display: 'digital', paths: CURRENT_INPUTS, optionalPaths: [PATHS.navigation.leeway], compute: (v) => currentSetDrift(v).set, format: 'bearing' },
  { id: 'current_drift', label: 'Current drift', unit: 'kn', category: 'navigation', display: 'digital', paths: CURRENT_INPUTS, optionalPaths: [PATHS.navigation.leeway], compute: (v) => currentSetDrift(v).drift, decimals: 1 },
  { id: 'satellites', label: 'Satellites in view', unit: '', category: 'navigation', display: 'digital', paths: [PATHS.sensors.gps.satellitesInView], warnLow: 5, dangerLow: 3, decimals: 0 },
  { id: 'hdop', label: 'GPS precision', unit: 'HDOP', category: 'navigation', display: 'digital', paths: [PATHS.sensors.gps.horizontalDilution], warnHigh: 4, dangerHigh: 8, decimals: 1 },

  // Route
  { id: 'xte', label: 'Cross track error', unit: 'NM', category: 'route', display: 'center', paths: [PATHS.navigation.courseGreatCircle.crossTrackError], min: -0.1, max: 0.1, sides: PORT_STBD, decimals: 3 },
  { id: 'dtw', label: 'Distance to waypoint', unit: 'NM', category: 'route', display: 'digital', paths: [PATHS.navigation.courseGreatCircle.nextPoint.distance], decimals: 2 },
  { id: 'btw', label: 'Bearing to waypoint', unit: '°T', category: 'route', display: 'digital', paths: [PATHS.navigation.courseGreatCircle.nextPoint.bearingTrue], format: 'bearing' },
  { id: 'vmg_wpt', label: 'VMG to waypoint', unit: 'kn', category: 'route', display: 'digital', paths: [PATHS.navigation.courseGreatCircle.nextPoint.velocityMadeGood], decimals: 1 },
  { id: 'ttg', label: 'Time to go', unit: 'h:min', category: 'route', display: 'digital', paths: WAYPOINT_TIME_INPUTS, compute: timeToWaypoint, format: 'duration' },
  { id: 'eta', label: 'Arrival time', unit: 'UTC', category: 'route', display: 'digital', paths: WAYPOINT_TIME_INPUTS, compute: timeToWaypoint, format: 'arrival' },

  // Wind
  { id: 'awa', label: 'Apparent wind angle', unit: '°', category: 'wind', display: 'wind', paths: [PATHS.environment.wind.angleApparent], bugPath: PATHS.environment.wind.angleTrueWater, format: 'bow' },
  { id: 'twa', label: 'True wind angle', unit: '°', category: 'wind', display: 'wind', paths: [PATHS.environment.wind.angleTrueWater], bugPath: PATHS.environment.wind.angleApparent, format: 'bow' },
  { id: 'twd', label: 'True wind direction', unit: '°T', category: 'wind', display: 'compass', paths: [PATHS.environment.wind.directionTrue], bugPath: PATHS.navigation.headingTrue, format: 'bearing' },
  { id: 'aws', label: 'Apparent wind speed', unit: 'kn', category: 'wind', display: 'digital', paths: [PATHS.environment.wind.speedApparent], decimals: 1 },
  { id: 'tws', label: 'True wind speed', unit: 'kn', category: 'wind', display: 'digital', paths: [PATHS.environment.wind.speedTrue], decimals: 1 },
  { id: 'beaufort', label: 'Wind force', unit: 'Bft', category: 'wind', display: 'digital', paths: [PATHS.environment.wind.speedTrue], compute: ([tws]) => beaufort(tws!), decimals: 0 },

  // Depth
  { id: 'depth_transducer', label: 'Depth below transducer', unit: 'm', category: 'depth', display: 'profile', paths: [PATHS.environment.depth.belowTransducer], dangerLow: 1, warnLow: 3, decimals: 1 },
  { id: 'depth_keel', label: 'Depth below keel', unit: 'm', category: 'depth', display: 'digital', paths: [PATHS.environment.depth.belowKeel], dangerLow: 1, warnLow: 3, decimals: 1 },
  { id: 'depth_surface', label: 'Depth below surface', unit: 'm', category: 'depth', display: 'digital', paths: [PATHS.environment.depth.belowSurface], decimals: 1 },

  // Sailing
  { id: 'polar_ratio', label: 'Polar speed ratio', unit: '%', category: 'performance', display: 'dial', paths: [PATHS.performance.polarSpeedRatio], min: 0, max: 120, decimals: 0 },
  { id: 'polar_speed', label: 'Polar speed', unit: 'kn', category: 'performance', display: 'digital', paths: [PATHS.performance.polarSpeed], decimals: 1 },
  { id: 'vmg', label: 'VMG to wind', unit: 'kn', category: 'performance', display: 'digital', paths: [PATHS.performance.velocityMadeGood], decimals: 1 },
  { id: 'target_twa', label: 'Target true wind angle', unit: '°', category: 'performance', display: 'digital', paths: [PATHS.performance.targetTwa], decimals: 0 },
  { id: 'leeway_angle', label: 'Leeway', unit: '°', category: 'performance', display: 'digital', paths: [PATHS.navigation.leeway], sides: PORT_STBD, decimals: 1 },
  { id: 'heel', label: 'Heel', unit: '°', category: 'performance', display: 'center', paths: [PATHS.navigation.attitude], attitude: 'roll', min: -45, max: 45, sides: PORT_STBD, warnHigh: 25, dangerHigh: 35, warnLow: -25, dangerLow: -35, decimals: 0 },
  { id: 'pitch', label: 'Trim', unit: '°', category: 'performance', display: 'center', paths: [PATHS.navigation.attitude], attitude: 'pitch', min: -20, max: 20, sides: ['bow down', 'bow up'], decimals: 0 },

  // Engine
  { id: 'rpm', label: 'Engine speed', unit: 'RPM', category: 'engine', display: 'dial', paths: [PATHS.propulsion.main.revolutions], min: 0, max: 4000, warnHigh: 3200, dangerHigh: 3600, decimals: 0 },
  { id: 'coolant_temp', label: 'Coolant temperature', unit: '°C', category: 'engine', display: 'dial', paths: [PATHS.propulsion.main.temperature], min: 0, max: 120, warnHigh: 90, dangerHigh: 100, decimals: 0 },
  { id: 'oil_pressure', label: 'Oil pressure', unit: 'bar', category: 'engine', display: 'dial', paths: [PATHS.propulsion.main.oilPressure], min: 0, max: 7, dangerLow: 1, warnLow: 1.5, decimals: 1 },
  { id: 'fuel_flow', label: 'Fuel flow', unit: 'l/h', category: 'engine', display: 'digital', paths: [PATHS.propulsion.main.fuelRate], decimals: 1 },
  { id: 'fuel_economy', label: 'Fuel per mile', unit: 'l/NM', category: 'engine', display: 'digital', paths: [PATHS.propulsion.main.fuelRate, PATHS.navigation.speedOverGround], compute: ([rate, sog]) => (sog! > 0.25 ? rate! / sog! : null), decimals: 2 },
  { id: 'engine_hours', label: 'Engine hours', unit: 'h', category: 'engine', display: 'digital', paths: [PATHS.propulsion.main.runTime], decimals: 0 },
  { id: 'transmission', label: 'Gear', unit: '', category: 'engine', display: 'digital', paths: [PATHS.propulsion.main.transmission], format: 'text' },

  // Tanks. shortcut: three literal paths, because adding them to PATHS changes the contract fingerprint Embarcarte pins.
  { id: 'fuel_level', label: 'Fuel', unit: '%', category: 'tanks', display: 'level', paths: [PATHS.tanks.fuel.level], min: 0, max: 100, dangerLow: 10, warnLow: 25, decimals: 0 },
  { id: 'fresh_water', label: 'Fresh water', unit: '%', category: 'tanks', display: 'level', paths: ['tanks.freshWater.0.currentLevel'], min: 0, max: 100, dangerLow: 10, warnLow: 20, decimals: 0 },
  { id: 'grey_water', label: 'Grey water', unit: '%', category: 'tanks', display: 'level', paths: ['tanks.wasteWater.0.currentLevel'], min: 0, max: 100, warnHigh: 80, dangerHigh: 95, decimals: 0 },
  { id: 'black_water', label: 'Black water', unit: '%', category: 'tanks', display: 'level', paths: ['tanks.blackWater.0.currentLevel'], min: 0, max: 100, warnHigh: 80, dangerHigh: 95, decimals: 0 },

  // Electrical
  { id: 'battery_v', label: 'House battery', unit: 'V', category: 'electrical', display: 'dial', paths: [PATHS.electrical.batteries.house.voltage], min: 10, max: 16, dangerLow: 11, warnLow: 11.8, warnHigh: 14.8, dangerHigh: 15.2, decimals: 1 },
  { id: 'battery_soc', label: 'State of charge', unit: '%', category: 'electrical', display: 'level', paths: [PATHS.electrical.batteries.house.stateOfCharge], min: 0, max: 100, dangerLow: 20, warnLow: 40, decimals: 0 },
  { id: 'battery_a', label: 'Battery current', unit: 'A', category: 'electrical', display: 'digital', paths: [PATHS.electrical.batteries.house.current], decimals: 1 },
  { id: 'battery_w', label: 'Battery power', unit: 'W', category: 'electrical', display: 'digital', paths: [PATHS.electrical.batteries.house.voltage, PATHS.electrical.batteries.house.current], compute: product, decimals: 0 },
  { id: 'alternator', label: 'Alternator', unit: 'A', category: 'electrical', display: 'digital', paths: [PATHS.electrical.batteries.alternator.current], decimals: 1 },
  { id: 'solar_w', label: 'Solar power', unit: 'W', category: 'electrical', display: 'digital', paths: [PATHS.electrical.solar.voltage, PATHS.electrical.solar.current], compute: product, decimals: 0 },
  { id: 'solar_v', label: 'Solar voltage', unit: 'V', category: 'electrical', display: 'digital', paths: [PATHS.electrical.solar.voltage], decimals: 1 },
  { id: 'solar_a', label: 'Solar current', unit: 'A', category: 'electrical', display: 'digital', paths: [PATHS.electrical.solar.current], decimals: 1 },

  // Environment
  { id: 'pressure', label: 'Barometer', unit: 'hPa', category: 'environment', display: 'digital', paths: [PATHS.environment.outside.pressure], decimals: 1 },
  { id: 'water_temp', label: 'Water temperature', unit: '°C', category: 'environment', display: 'digital', paths: [PATHS.environment.water.temperature], decimals: 1 },
  { id: 'air_temp', label: 'Air temperature', unit: '°C', category: 'environment', display: 'digital', paths: [PATHS.environment.outside.temperature], decimals: 1 },
  { id: 'humidity', label: 'Humidity', unit: '%', category: 'environment', display: 'digital', paths: [PATHS.environment.outside.humidity], decimals: 0 },
  { id: 'dew_point', label: 'Dew point', unit: '°C', category: 'environment', display: 'digital', paths: [PATHS.environment.outside.temperature, PATHS.environment.outside.humidity], compute: ([air, humidity]) => dewPoint(air!, humidity!), decimals: 1 },

  // Autopilot
  { id: 'ap_heading', label: 'Autopilot target', unit: '°T', category: 'autopilot', display: 'compass', paths: [PATHS.steering.autopilot.target.headingTrue], bugPath: PATHS.navigation.headingTrue, format: 'bearing' },
  { id: 'rudder', label: 'Rudder', unit: '°', category: 'autopilot', display: 'center', paths: [PATHS.steering.rudderAngle], min: -35, max: 35, sides: PORT_STBD, decimals: 0 },
  { id: 'rudder_cmd', label: 'Rudder command', unit: '°', category: 'autopilot', display: 'center', paths: [PATHS.steering.autopilot.target.rudderAngle], min: -35, max: 35, sides: PORT_STBD, decimals: 0 },
  { id: 'drive_current', label: 'Drive current', unit: 'A', category: 'autopilot', display: 'digital', paths: [PATHS.steering.autopilot.drive.motorCurrent], warnHigh: 10, dangerHigh: 15, decimals: 1 },
];

/** Instruments that need a tall tile: the round gauges and the seabed profile. */
export function isGauge(instrument: InstrumentDefinition): boolean {
  return ['dial', 'compass', 'wind', 'profile'].includes(instrument.display);
}

export function getInstrumentById(id: string): InstrumentDefinition | undefined {
  return INSTRUMENT_CATALOG.find((i) => i.id === id);
}
