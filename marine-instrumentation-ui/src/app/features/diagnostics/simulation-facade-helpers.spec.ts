import {
  errorMessage,
  formatValue,
  groupForPath,
  isNotFoundError,
  unitForPath,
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
    expect(groupForPath('electrical.batteries.voltage')).toBe('electrical');
    expect(groupForPath('elec.voltage')).toBe('electrical');
    expect(groupForPath('unknown.path')).toBe('system');
  });

  it('turns API failures into actionable messages', () => {
    expect(errorMessage({ status: 409 })[0]).toContain('Another run is active');
    expect(errorMessage(new Error('scenario-not-found'))[0]).toContain(
      'no longer in the simulator',
    );
    expect(isNotFoundError({ status: 404 })).toBe(true);
    expect(isNotFoundError(new Error('x'))).toBe(false);
    expect(errorMessage({ status: 0 })[0]).toContain('npm run bench');
  });
});
