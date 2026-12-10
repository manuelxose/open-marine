import { PATHS } from '@omi/marine-data-contract';
import type { DataPoint } from '../../../core/models/datapoint.models';
import { beaufort, currentSetDrift, dewPoint, estimateLeeway } from './derived-values';
import { INSTRUMENT_CATALOG, INSTRUMENT_CATEGORIES, getInstrumentById } from './instrument-catalog';
import { readInstrument } from './instrument-reading';

const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);
const METRIC = { speed: 'kn', depth: 'm' } as const;

function read(id: string, values: Record<string, unknown>, units: Parameters<typeof readInstrument>[2] = METRIC, age = 0) {
  return readInstrument(
    getInstrumentById(id)!,
    (path) => (path in values ? ({ path, value: values[path], timestamp: NOW - age, source: 'test' } as DataPoint<unknown>) : undefined),
    units,
    (timestamp) => (timestamp === null ? 'missing' : NOW - timestamp > 15_000 ? 'stale' : 'good'),
    NOW,
  );
}

describe('instrument catalogue', () => {
  it('has unique ids and a category for every entry', () => {
    expect(new Set(INSTRUMENT_CATALOG.map((i) => i.id)).size).toBe(INSTRUMENT_CATALOG.length);
    const categories = INSTRUMENT_CATEGORIES.map((c) => c.id);
    expect(INSTRUMENT_CATALOG.filter((i) => !categories.includes(i.category))).toEqual([]);
    expect(categories.filter((id) => !INSTRUMENT_CATALOG.some((i) => i.category === id))).toEqual([]);
  });

  it('gives every gauge with a scale a usable range', () => {
    const scaled = INSTRUMENT_CATALOG.filter((i) => ['dial', 'level', 'center'].includes(i.display));
    expect(scaled.filter((i) => !(i.max! > i.min!))).toEqual([]);
  });
});

describe('readInstrument', () => {
  it('follows the speed unit, scale included', () => {
    const values = { [PATHS.navigation.speedOverGround]: 5 };
    expect(read('sog', values)).toMatchObject({ text: '9.7', unit: 'kn', scale: { max: 16 } });
    expect(read('sog', values, { speed: 'km/h', depth: 'm' })).toMatchObject({ text: '18.0', unit: 'km/h', scale: { max: 30 } });
  });

  it('converts depth limits with the depth unit', () => {
    const values = { [PATHS.environment.depth.belowKeel]: 2 };
    expect(read('depth_keel', values)).toMatchObject({ text: '2.0', level: 'warn', limit: 'Low' });
    expect(read('depth_keel', values, { speed: 'kn', depth: 'ft' })).toMatchObject({ text: '6.6', unit: 'ft', level: 'warn' });
  });

  it('names the side instead of showing a sign', () => {
    expect(read('rudder', { [PATHS.steering.rudderAngle]: -0.1 })).toMatchObject({ text: '6', unit: '° P' });
    expect(read('rudder', { [PATHS.steering.rudderAngle]: -0.001 })).toMatchObject({ text: '0', unit: '°' });
    expect(read('heel', { [PATHS.navigation.attitude]: { roll: -0.5, pitch: 0 } })).toMatchObject({ text: '29', unit: '° P', level: 'warn' });
  });

  it('pads bearings and never shows 360', () => {
    expect(read('hdg_mag', { [PATHS.navigation.headingMagnetic]: 1.2 }).text).toBe('069');
    expect(read('hdg_mag', { [PATHS.navigation.headingMagnetic]: 2 * Math.PI - 0.001 }).text).toBe('000');
  });

  it('computes time to go and arrival, and neither when drifting away', () => {
    const { distance, velocityMadeGood } = PATHS.navigation.courseGreatCircle.nextPoint;
    expect(read('ttg', { [distance]: 18_000, [velocityMadeGood]: 4 }).text).toBe('1:15');
    expect(read('eta', { [distance]: 18_000, [velocityMadeGood]: 4 }).text).toBe('13:15');
    expect(read('ttg', { [distance]: 18_000, [velocityMadeGood]: -1 }).text).toBe('---');
  });

  it('shows no value when an input is missing or stale', () => {
    expect(read('battery_w', { [PATHS.electrical.batteries.house.voltage]: 12 })).toMatchObject({ text: '---', quality: 'missing' });
    expect(read('sog', { [PATHS.navigation.speedOverGround]: 5 }, METRIC, 20_000)).toMatchObject({ text: '---', value: null, quality: 'stale' });
  });
});

describe('derived values', () => {
  it('computes the current from ground and water motion', () => {
    const { set, drift } = currentSetDrift([Math.SQRT2, Math.PI / 4, 1, 0]); // north 1 through water, pushed east 1
    expect(drift).toBeCloseTo(1);
    expect(set).toBeCloseTo(Math.PI / 2);
  });

  it('does not take leeway for current', () => {
    const slide = 0.1; // pointing north, sliding to starboard, no current
    expect(currentSetDrift([3, slide, 3, 0, slide]).drift).toBeCloseTo(0);
    const motion = {
      [PATHS.navigation.speedOverGround]: 3,
      [PATHS.navigation.courseOverGroundTrue]: slide,
      [PATHS.navigation.speedThroughWater]: 3,
      [PATHS.navigation.headingTrue]: 0,
    };
    expect(read('current_drift', { ...motion, [PATHS.navigation.leeway]: slide }).text).toBe('0.0');
    expect(read('current_drift', motion).text).toBe('0.6'); // still works without the sensor
  });

  it('estimates leeway from heel, towards the low side', () => {
    const deg = Math.PI / 180;
    expect(estimateLeeway(10, 15 * deg, 6 * 0.514444)! / deg).toBeCloseTo(4.17, 2);
    expect(estimateLeeway(10, -15 * deg, 6 * 0.514444)! / deg).toBeCloseTo(-4.17, 2);
    expect(estimateLeeway(10, 30 * deg, 1.5 * 0.514444)! / deg).toBeCloseTo(20);
    expect(estimateLeeway(0, 15 * deg, 3)).toBeNull();
    expect(estimateLeeway(10, 15 * deg, 0.2)).toBeNull();
  });

  it('grades wind force and dew point', () => {
    expect([0, 8, 33].map(beaufort)).toEqual([0, 5, 12]);
    expect(dewPoint(293.15, 0.5)! - 273.15).toBeCloseTo(9.3, 1);
    expect(dewPoint(293.15, 0)).toBeNull();
  });
});
