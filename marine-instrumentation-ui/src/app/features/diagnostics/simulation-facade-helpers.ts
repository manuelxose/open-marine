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

const GROUPS: Record<string, string> = {
  nav: 'navigation',
  navigation: 'navigation',
  wind: 'wind',
  depth: 'environment',
  env: 'environment',
  environment: 'environment',
  elec: 'electrical',
  electrical: 'electrical',
  power: 'electrical',
  motor: 'motor',
  drive: 'motor',
  propulsion: 'motor',
  ap: 'autopilot',
  autopilot: 'autopilot',
  steering: 'autopilot',
  ais: 'ais',
  uart: 'uart',
};

/** Group id of a bench channel or Signal K path; its name is `simulation.groups.<id>`. */
export function groupForPath(path: string): string {
  return GROUPS[path.split('.')[0] ?? ''] ?? 'system';
}

/** Phrase and values for `LanguageService.translate`. */
export function errorMessage(error: unknown): [phrase: string, params?: { reason: string }] {
  const status =
    typeof error === 'object' && error !== null && 'status' in error ? Number((error as { status: unknown }).status) : 0;
  const code =
    error instanceof SimulationApiError ? error.code : error instanceof Error ? error.message : String(error ?? '');

  if (code.includes('closed-loop-unavailable'))
    return ['The simulator has no simulated autopilot. Start marine-autopilot-engine with AP_MOTOR_BACKEND=sim and AP_SENSOR_BACKEND=sim, and the simulator with --autopilot http://<host>:3990.'];
  if (code.includes('autopilot token required'))
    return ['The autopilot rejected the simulator: start both with the same AP_API_TOKEN.'];
  if (code.includes('closed-loop autopilot request failed'))
    return ['The simulated autopilot rejected the scenario: {reason}', { reason: code.replace('closed-loop autopilot request failed: ', '') }];
  if (code.includes('scenario-not-found')) return ['The scenario is no longer in the simulator. Reload the scenarios.'];
  if (code.includes('run-busy') || status === 409) return ['Another run is active. Abort it before starting a new one.'];
  if (code.includes('invalid-arm-token') || status === 401) return ['The arming token has expired. Start the run again.'];
  if (status === 0)
    return ['Could not reach the simulator (port 4100). Start it with `npm run bench` or check testBenchHost.'];

  return code ? ['The simulator could not do that: {reason}', { reason: code }] : ['The simulator could not do that.'];
}

export function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in (error as Record<string, unknown>) &&
    (error as { status: unknown }).status === 404
  );
}
