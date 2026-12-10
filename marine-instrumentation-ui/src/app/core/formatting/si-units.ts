/**
 * Signal K publishes SI units; the instrument catalogue `unit` is the display unit.
 * Converts one SI value into that display unit (unknown units pass through).
 */
export function siToDisplayUnits(value: number, displayUnit: string, wrap360 = false): number {
  const unit = displayUnit.trim().toLowerCase();
  if (unit === '°c') return value - 273.15; // K
  if (unit.startsWith('°')) {
    const deg = (value * 180) / Math.PI; // rad
    return wrap360 ? ((deg % 360) + 360) % 360 : deg;
  }
  switch (unit) {
    case 'kts':
    case 'kt':
    case 'kn':
      return value * 1.94384; // m/s
    case 'km/h':
      return value * 3.6; // m/s
    case 'ft':
      return value * 3.28084; // m
    case 'rpm':
      return value * 60; // Hz
    case 'hpa':
      return value / 100; // Pa
    case 'bar':
      return value / 100_000; // Pa
    case '%':
      return value * 100; // ratio 0–1
    case 'l/h':
      return value * 3_600_000; // m³/s
    case 'l/nm':
      return value * 1_852_000; // m³/m
    case 'h':
      return value / 3600; // s
    case 'nm':
      return value / 1852; // m
    default:
      return value;
  }
}
