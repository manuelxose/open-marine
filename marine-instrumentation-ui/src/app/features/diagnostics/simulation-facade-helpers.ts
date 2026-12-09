import { SimulationApiError } from '../../data-access/simulation/simulation-api.service';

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
    return 'No se pudo conectar con el banco de simulacion (puerto 4100). Arrancalo con `npm run bench` o revisa testBenchHost en Ajustes.';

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
