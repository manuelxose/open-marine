export function formatSpeed(mps: number | null | undefined, unit: 'kn' | 'm/s' | 'km/h' = 'kn'): { value: string; unit: string } {
  if (mps === null || mps === undefined || !Number.isFinite(mps)) return { value: '--', unit };
  
  let val = mps;
  if (unit === 'kn') val = mps * 1.94384;
  else if (unit === 'km/h') val = mps * 3.6;
  
  return { value: val.toFixed(1), unit };
}

export function formatAngleDegrees(radians: number | null | undefined): { value: string; unit: string } {
  if (radians === null || radians === undefined || !Number.isFinite(radians)) return { value: '--', unit: '°' };
  let degrees = (radians * 180) / Math.PI;
  // Normalize to 0-360
  degrees = degrees % 360;
  if (degrees < 0) degrees += 360;
  return { value: degrees.toFixed(0).padStart(3, '0'), unit: '°' };
}

/** Angle off the bow, 0–180 with its side ("112", "°P"), the way wind dials are graduated. */
export function formatBowAngle(radians: number | null | undefined): { value: string; unit: string } {
  if (radians === null || radians === undefined || !Number.isFinite(radians)) return { value: '--', unit: '°' };
  const degrees = Math.round((((radians * 180) / Math.PI) % 360) + 360) % 360;
  const offBow = degrees > 180 ? 360 - degrees : degrees;
  const side = offBow === 0 || offBow === 180 ? '' : degrees > 180 ? 'P' : 'S';
  return { value: String(offBow).padStart(3, '0'), unit: `°${side}` };
}

export function formatDepth(meters: number | null | undefined, unit: 'm' | 'ft' = 'm'): { value: string; unit: string } {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return { value: '--', unit };
  
  let val = meters;
  if (unit === 'ft') val = meters * 3.28084;

  return { value: val.toFixed(1), unit };
}

export function formatVoltage(volts: number | null | undefined): { value: string; unit: string } {
  if (volts === null || volts === undefined || !Number.isFinite(volts)) return { value: '--', unit: 'V' };
  return { value: volts.toFixed(1), unit: 'V' };
}

export function formatCurrent(amps: number | null | undefined): { value: string; unit: string } {
  if (amps === null || amps === undefined || !Number.isFinite(amps)) return { value: '--', unit: 'A' };
  return { value: amps.toFixed(1), unit: 'A' };
}

export function formatPower(watts: number | null | undefined): { value: string; unit: string } {
  if (watts === null || watts === undefined || !Number.isFinite(watts)) return { value: '--', unit: 'W' };
  const abs = Math.abs(watts);
  if (abs >= 1000) {
    return { value: (watts / 1000).toFixed(1), unit: 'kW' };
  }
  return { value: watts.toFixed(0), unit: 'W' };
}

export function formatCoordinate(value: number | null | undefined, type: 'lat' | 'lon'): string {
  if (value === null || value === undefined) return '--';
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const min = (abs - deg) * 60;
  let dir = '';
  if (type === 'lat') dir = value >= 0 ? 'N' : 'S';
  if (type === 'lon') dir = value >= 0 ? 'E' : 'W';
  // ddd°mm.mmm'
  return `${deg.toString().padStart(type === 'lon' ? 3 : 2, '0')}° ${min.toFixed(3)}' ${dir}`;
}

export function formatNumber(value: number | null | undefined, fraction = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--';
  return value.toFixed(fraction);
}

/** Signal K sends temperature in Kelvin. Convert to °C (default) or °F. */
export function formatTemperature(kelvin: number | null | undefined, unit: '°C' | '°F' = '°C'): { value: string; unit: string } {
  if (kelvin === null || kelvin === undefined || !Number.isFinite(kelvin)) return { value: '--', unit };
  let val = kelvin - 273.15; // K → °C
  if (unit === '°F') val = val * 9 / 5 + 32;
  return { value: val.toFixed(1), unit };
}

/** Signal K sends pressure in Pascals. Convert to hPa (mbar). */
export function formatPressure(pascals: number | null | undefined): { value: string; unit: string } {
  if (pascals === null || pascals === undefined || !Number.isFinite(pascals)) return { value: '--', unit: 'hPa' };
  const hpa = pascals / 100;
  return { value: hpa.toFixed(1), unit: 'hPa' };
}

/** Signal K sends revolutions in Hz (revolutions per second). Convert to RPM. */
export function formatRpm(hertz: number | null | undefined): { value: string; unit: string } {
  if (hertz === null || hertz === undefined || !Number.isFinite(hertz)) return { value: '--', unit: 'RPM' };
  const rpm = hertz * 60;
  return { value: rpm.toFixed(0), unit: 'RPM' };
}

/** Signal K sends ratio 0–1. Convert to percentage. */
export function formatPercent(ratio: number | null | undefined): { value: string; unit: string } {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return { value: '--', unit: '%' };
  return { value: (ratio * 100).toFixed(0), unit: '%' };
}

/** "0 s", "42 s", "3 min", "2 h": how old the panel's newest reading is. */
export function formatDataAge(ageMs: number): string {
  const seconds = Math.max(0, Math.floor(ageMs / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
}

/** "14:05:09 UTC": wall-clock time of an event, in the same UTC the top bar shows. */
export function formatUtcClock(timestamp: number): string {
  return `${new Date(timestamp).toISOString().slice(11, 19)} UTC`;
}
