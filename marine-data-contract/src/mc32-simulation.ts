/** Isolated simulation interchange; this contract is not a hardware safety claim. */
export const MC32_SIMULATION_CONTRACT = 'org.openmarine.mc32.simulation-response';
export const MC32_SIMULATION_VERSION = 3;
export const MC32_ACTIONS = ['observe', 'configure', 'stop', 'reset', 'safety-stop'] as const;
export const MC32_ERRORS = [
  'UNAUTHENTICATED',
  'INVALID_PAYLOAD',
  'FORBIDDEN',
  'STALE_OR_INVALID',
  'SAFETY_STOP_ACTIVE',
  'SAFETY_RECOVERY_DENIED',
  'INCOMPATIBLE_RESPONSE_VERSION',
  'REPLAY',
  'INVALID_SESSION',
] as const;
export type Mc32Action = (typeof MC32_ACTIONS)[number];
export const MC32_SESSION_CONTRACT = 'org.openmarine.mc32.command-session';
export type Mc32Session = {
  contract: typeof MC32_SESSION_CONTRACT;
  version: 1;
  id: string;
  principal: string;
  deviceId: string;
  epoch: string;
  expiresAt: number;
  capabilities: Mc32Action[];
};

export function validateMc32Session(
  value: unknown,
  expected: {
    principal: string;
    deviceId: string;
    epoch: string;
    allowedCapabilities: readonly Mc32Action[];
    now: number;
  },
): value is Mc32Session {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const session = value as Record<string, unknown>;
  return (
    Object.keys(session).sort().join(',') ===
      'capabilities,contract,deviceId,epoch,expiresAt,id,principal,version' &&
    session.contract === MC32_SESSION_CONTRACT &&
    session.version === 1 &&
    typeof session.id === 'string' &&
    /^[a-f0-9]{64}$/.test(session.id) &&
    session.principal === expected.principal &&
    session.deviceId === expected.deviceId &&
    session.epoch === expected.epoch &&
    Number.isSafeInteger(expected.now) &&
    typeof session.expiresAt === 'number' &&
    Number.isSafeInteger(session.expiresAt) &&
    session.expiresAt > expected.now &&
    session.expiresAt <= expected.now + 30000 &&
    Array.isArray(session.capabilities) &&
    session.capabilities.includes('observe') &&
    session.capabilities.every(
      (action) => MC32_ACTIONS.includes(action) && expected.allowedCapabilities.includes(action),
    ) &&
    new Set(session.capabilities).size === session.capabilities.length
  );
}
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
      result: null | {
        capabilities: Mc32Action[];
        emergencyStop: boolean;
        position: { latitude: number; longitude: number };
      };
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
      MC32_ERRORS.includes(v.error as (typeof MC32_ERRORS)[number]) &&
      (v.error !== 'SAFETY_STOP_ACTIVE' || v.action === 'configure') &&
      (v.error !== 'SAFETY_RECOVERY_DENIED' || v.action === 'reset')
    );
  if (v.ok !== true || keys !== 'action,contract,deviceId,epoch,ok,result,version') return false;
  if (v.action !== 'observe') return v.result === null;
  if (!v.result || typeof v.result !== 'object' || Array.isArray(v.result)) return false;
  const result = v.result as Record<string, unknown>;
  if (!result.position || typeof result.position !== 'object' || Array.isArray(result.position))
    return false;
  const position = result.position as Record<string, unknown>;
  return (
    Object.keys(result).sort().join(',') === 'capabilities,emergencyStop,position' &&
    Object.keys(position).sort().join(',') === 'latitude,longitude' &&
    typeof position.latitude === 'number' &&
    Number.isFinite(position.latitude) &&
    Math.abs(position.latitude) <= 90 &&
    typeof position.longitude === 'number' &&
    Number.isFinite(position.longitude) &&
    Math.abs(position.longitude) <= 180 &&
    typeof result.emergencyStop === 'boolean' &&
    Array.isArray(result.capabilities) &&
    result.capabilities.includes('observe') &&
    result.capabilities.every((action) => MC32_ACTIONS.includes(action)) &&
    result.capabilities.every((action) => expected.allowedCapabilities.includes(action)) &&
    new Set(result.capabilities).size === result.capabilities.length
  );
}

export const MC32_SAFETY_EVENT_CONTRACT = 'org.openmarine.mc32.simulated-safety-event';
export type Mc32SafetyEvent = {
  contract: typeof MC32_SAFETY_EVENT_CONTRACT;
  version: 1;
  deviceId: string;
  epoch: string;
  requestNonce: string;
  action: 'safety-stop' | 'reset';
  simulatedStop: boolean;
};

export function validateMc32SafetyEvent(
  value: unknown,
  expected: {
    deviceId: string;
    epoch: string;
    requestNonce: string;
    action: 'safety-stop' | 'reset';
  },
): value is Mc32SafetyEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const event = value as Record<string, unknown>;
  return (
    Object.keys(event).sort().join(',') ===
      'action,contract,deviceId,epoch,requestNonce,simulatedStop,version' &&
    event.contract === MC32_SAFETY_EVENT_CONTRACT &&
    event.version === 1 &&
    (expected.action === 'safety-stop' || expected.action === 'reset') &&
    typeof expected.requestNonce === 'string' &&
    /^[a-f0-9]{32}$/.test(expected.requestNonce) &&
    event.action === expected.action &&
    event.deviceId === expected.deviceId &&
    event.epoch === expected.epoch &&
    event.requestNonce === expected.requestNonce &&
    event.simulatedStop === (expected.action === 'safety-stop')
  );
}
