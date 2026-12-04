import {
  asGeoPosition,
  approachAngle,
  detailedErrorMessage,
  formatValue,
  groupForPath,
  isNotFoundError,
  projectPosition,
  unitForPath,
  wrapRadians,
} from './simulation-facade-helpers';

describe('simulation facade helpers', () => {
  it('formats numbers, objects and strings for the data table', () => {
    expect(formatValue(3)).toBe('3');
    expect(formatValue(1 / 3)).toBe('0.3333');
    expect(formatValue({ a: 1 })).toBe('{"a":1}');
    expect(formatValue('x')).toBe('x');
  });

  it('infers unit and group from the Signal K path', () => {
    expect(unitForPath('steering.rudderAngle')).toBe('rad');
    expect(unitForPath('navigation.speedOverGround')).toBe('m/s');
    expect(unitForPath('foo')).toBe('');
    expect(groupForPath('electrical.batteries.voltage')).toBe('Energía');
    expect(groupForPath('unknown.path')).toBe('Sistema');
  });

  it('accepts only finite geo positions', () => {
    expect(asGeoPosition({ latitude: 43, longitude: -8 })).toEqual({ latitude: 43, longitude: -8 });
    expect(asGeoPosition({ latitude: Number.NaN, longitude: 0 })).toBeNull();
    expect(asGeoPosition('nope')).toBeNull();
  });

  it('keeps angles in range and projects positions northwards', () => {
    expect(wrapRadians(-Math.PI / 2)).toBeCloseTo((3 * Math.PI) / 2);
    expect(approachAngle(0, 1, 0.25)).toBeCloseTo(0.25);
    const moved = projectPosition({ latitude: 43, longitude: -8 }, 0, 1852);
    expect(moved.latitude).toBeGreaterThan(43);
    expect(moved.longitude).toBeCloseTo(-8, 4);
  });

  it('turns API failures into actionable messages', () => {
    expect(detailedErrorMessage({ status: 409 })).toContain('ejecucion activa');
    expect(detailedErrorMessage(new Error('scenario-not-found'))).toContain(
      'escenario ya no existe',
    );
    expect(isNotFoundError({ status: 404 })).toBe(true);
    expect(isNotFoundError(new Error('x'))).toBe(false);
  });
});
