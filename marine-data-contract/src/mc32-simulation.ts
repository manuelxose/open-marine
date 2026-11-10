/** Isolated simulation interchange; this contract is not a hardware safety claim. */
export const MC32_SIMULATION_CONTRACT = 'org.openmarine.mc32.simulation-response';
export const MC32_SIMULATION_VERSION = 1;
export const MC32_ACTIONS = ['observe', 'configure', 'stop', 'reset', 'safety-stop'] as const;
export const MC32_ERRORS = [
  'UNAUTHENTICATED',
  'INVALID_PAYLOAD',
  'FORBIDDEN',
  'STALE_OR_INVALID',
  'SAFETY_STOP_ACTIVE',
  'REPLAY',
] as const;
export type Mc32Action = (typeof MC32_ACTIONS)[number];
export type Mc32Response = {
  contract: typeof MC32_SIMULATION_CONTRACT;
  version: typeof MC32_SIMULATION_VERSION;
  action: Mc32Action;
  deviceId: string;
  epoch: string;
} & (
  | { ok: false; error: (typeof MC32_ERRORS)[number] }
  | {
      ok: true;
      result: null | { capabilities: Mc32Action[]; emergencyStop: boolean; position: { latitude: number; longitude: number } };
    }
);

export function validateMc32Response(
  value: unknown,
  expected: {
    action: Mc32Action;
    deviceId: string;
    epoch: string;
    allowedCapabilities: readonly Mc32Action[];
  },
): value is Mc32Response {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v).sort().join(',');
  if (
    !MC32_ACTIONS.includes(expected.action) ||
    !expected.deviceId ||
    !expected.epoch ||
    !Array.isArray(expected.allowedCapabilities) ||
    !expected.allowedCapabilities.every((action) => MC32_ACTIONS.includes(action)) ||
    v.contract !== MC32_SIMULATION_CONTRACT ||
    v.version !== MC32_SIMULATION_VERSION ||
    v.action !== expected.action ||
    v.deviceId !== expected.deviceId ||
    v.epoch !== expected.epoch
  )
    return false;
  if (v.ok === false)
    return (
      keys === 'action,contract,deviceId,epoch,error,ok,version' &&
      MC32_ERRORS.includes(v.error as (typeof MC32_ERRORS)[number])
    );
  if (v.ok !== true || keys !== 'action,contract,deviceId,epoch,ok,result,version') return false;
  if (v.action !== 'observe') return v.result === null;
  if (!v.result || typeof v.result !== 'object' || Array.isArray(v.result)) return false;
  const result = v.result as Record<string, unknown>;
  if (!result.position || typeof result.position !== 'object' || Array.isArray(result.position)) return false;
  const position = result.position as Record<string, unknown>;
  return (
    Object.keys(result).sort().join(',') === 'capabilities,emergencyStop,position' &&
    Object.keys(position).sort().join(',') === 'latitude,longitude' &&
    typeof position.latitude === 'number' && Number.isFinite(position.latitude) && Math.abs(position.latitude) <= 90 &&
    typeof position.longitude === 'number' && Number.isFinite(position.longitude) && Math.abs(position.longitude) <= 180 &&
    typeof result.emergencyStop === 'boolean' &&
    Array.isArray(result.capabilities) &&
    result.capabilities.every((action) => MC32_ACTIONS.includes(action)) &&
    result.capabilities.every((action) => expected.allowedCapabilities.includes(action)) &&
    new Set(result.capabilities).size === result.capabilities.length
  );
}
