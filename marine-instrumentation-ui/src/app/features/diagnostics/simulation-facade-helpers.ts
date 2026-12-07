import { SimulationApiError } from '../../data-access/simulation/simulation-api.service';

export function validGeoPosition(latitude: unknown, longitude: unknown): GeoPosition | null {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude };
}

export function asGeoPosition(value: unknown): GeoPosition | null {
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value) && value.length >= 2) {
    const [longitude, latitude] = value as unknown[];
    return validGeoPosition(latitude, longitude);
  }
  const candidate = value as {
    latitude?: unknown;
    longitude?: unknown;
    lat?: unknown;
    lon?: unknown;
  };
  return validGeoPosition(
    candidate.latitude ?? candidate.lat,
    candidate.longitude ?? candidate.lon,
  );
}

export function normalizeRouteWaypoints(value: unknown): GeoPosition[] {
  if (!Array.isArray(value)) return [];
  const result: GeoPosition[] = [];
  for (const item of value) {
    const position =
      asGeoPosition(item) ?? asGeoPosition((item as { position?: unknown } | null)?.position);
    if (position) result.push(position);
  }
  return result;
}

export function formatValue(value: unknown): string {
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(4);
  if (typeof value === 'object' && value !== null) return JSON.stringify(value);
  return String(value);
}

export function unitForPath(path: string): string {
  if (/heading|angle|rudder/i.test(path)) return 'rad';
  if (/speed/i.test(path)) return 'm/s';
  if (/voltage/i.test(path)) return 'V';
  if (/current/i.test(path)) return 'A';
  if (/depth/i.test(path)) return 'm';
  return '';
}

export function groupForPath(path: string): string {
  const root = path.split('.')[0] ?? 'system';
  const labels: Record<string, string> = {
    nav: 'Navegación',
    steering: 'Autopiloto',
    autopilot: 'Autopiloto',
    drive: 'Motor',
    motor: 'Motor',
    power: 'Energía',
    electrical: 'Energía',
    environment: 'Entorno',
    sensors: 'Sensores',
    propulsion: 'Propulsión',
    uart: 'UART',
    communication: 'Comunicaciones',
  };
  return labels[root] ?? 'Sistema';
}

export function errorMessage(error: unknown): string {
  return detailedErrorMessage(error);
}

export function detailedErrorMessage(error: unknown): string {
  const status =
    error instanceof SimulationApiError
      ? error.status
      : typeof error === 'object' &&
          error !== null &&
          'status' in (error as Record<string, unknown>)
        ? Number((error as { status: unknown }).status)
        : 0;
  const code =
    error instanceof SimulationApiError
      ? error.code
      : error instanceof Error
        ? error.message
        : String(error ?? '');

  if (code.includes('closed-loop-unavailable')) {
    return 'El banco de simulacion no tiene el piloto automatico sim configurado. Arranca marine-autopilot-engine con AP_MOTOR_BACKEND=sim y AP_SENSOR_BACKEND=sim, y el banco con --autopilot http://<host>:3990.';
  }
  if (code.includes('autopilot token required')) {
    return 'El piloto automatico rechazo la orden del banco: arranca el piloto y el banco con el mismo AP_API_TOKEN.';
  }
  if (code.includes('closed-loop autopilot request failed')) {
    return `El piloto automatico sim rechazo el escenario: ${code.replace('closed-loop autopilot request failed: ', '')}`;
  }
  if (code.includes('scenario-not-found'))
    return 'El escenario ya no existe en el catalogo del banco. Reinicia o refresca los escenarios.';
  if (code.includes('run-busy') || status === 409)
    return 'Ya existe una ejecucion activa. Aborta la ejecucion actual antes de iniciar otra.';
  if (code.includes('invalid-arm-token') || status === 401)
    return 'El token de armado ha caducado. Vuelve a iniciar la ejecucion.';
  if (status === 0)
    return 'No se pudo conectar con el banco de simulacion. Revisa testBenchHost y que el servicio escuche en el puerto 4100.';

  return code
    ? `No se pudo ejecutar la operacion de simulacion: ${code}`
    : 'No se pudo ejecutar la operacion de simulacion.';
}

export function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in (error as Record<string, unknown>) &&
    (error as { status: unknown }).status === 404
  );
}

export interface GeoPosition {
  latitude: number;
  longitude: number;
}

export const wrapRadians = (value: number): number =>
  ((value % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
export const wrapToPi = (value: number): number => {
  const wrapped = wrapRadians(value);
  return wrapped > Math.PI ? wrapped - Math.PI * 2 : wrapped;
};

export const approachAngle = (current: number, target: number, maxDelta: number): number => {
  const delta = wrapToPi(target - current);
  if (Math.abs(delta) <= maxDelta) return wrapRadians(target);
  return wrapRadians(current + Math.sign(delta) * maxDelta);
};

export const projectPosition = (
  origin: GeoPosition,
  bearingRad: number,
  distanceMeters: number,
): GeoPosition => {
  if (distanceMeters <= 0) return origin;
  const north = Math.cos(bearingRad) * distanceMeters;
  const east = Math.sin(bearingRad) * distanceMeters;
  const latitude = origin.latitude + north / 111_320;
  const longitude =
    origin.longitude + east / (111_320 * Math.cos((origin.latitude * Math.PI) / 180));
  return { latitude, longitude };
};
