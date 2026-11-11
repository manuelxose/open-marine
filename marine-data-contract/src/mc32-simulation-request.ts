import type { Mc32Action } from './mc32-simulation.js';

export const MC32_SIMULATION_REQUEST_CONTRACT = 'org.openmarine.mc32.simulation-request';
export const MC32_SIMULATION_REQUEST_VERSION = 1;

type RequestBase = {
  version: 1;
  deviceId: string;
  epoch: string;
  scope: 'isolated-simulator';
  issuedAt: number;
  nonce: string;
  latitude: number;
  longitude: number;
};
export type Mc32SimulationRequest = RequestBase &
  (
    | { action: Exclude<Mc32Action, 'configure'> }
    | {
        action: 'configure';
        cruiseSpeedKt: number;
        trueWindDirDeg: number;
        trueWindSpeedKt: number;
      }
  );

/** Shape, grant, identity and freshness only; signature and replay are checked by the consumer. */
export function validateMc32SimulationRequest(
  value: unknown,
  context: {
    deviceId: string;
    epoch: string;
    actions: readonly Mc32Action[];
    now: number;
  },
): 'INVALID_PAYLOAD' | 'FORBIDDEN' | 'STALE_OR_INVALID' | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'INVALID_PAYLOAD';
  const command = value as Record<string, unknown>;
  if (
    Object.keys(command).sort().join(',') !==
    (command.action === 'configure'
      ? 'action,cruiseSpeedKt,deviceId,epoch,issuedAt,latitude,longitude,nonce,scope,trueWindDirDeg,trueWindSpeedKt,version'
      : 'action,deviceId,epoch,issuedAt,latitude,longitude,nonce,scope,version')
  )
    return 'INVALID_PAYLOAD';
  if (
    command.version !== MC32_SIMULATION_REQUEST_VERSION ||
    command.epoch !== context.epoch ||
    command.deviceId !== context.deviceId ||
    command.scope !== 'isolated-simulator' ||
    (command.action !== 'stop' &&
      command.action !== 'reset' &&
      command.action !== 'safety-stop' &&
      command.action !== 'observe' &&
      command.action !== 'configure') ||
    !context.actions.includes(command.action)
  )
    return 'FORBIDDEN';
  if (
    !Number.isSafeInteger(context.now) ||
    !Number.isSafeInteger(command.issuedAt) ||
    typeof command.issuedAt !== 'number' ||
    Math.abs(context.now - command.issuedAt) > 30000 ||
    typeof command.nonce !== 'string' ||
    !/^[a-f0-9]{32}$/.test(command.nonce)
  )
    return 'STALE_OR_INVALID';
  if (
    typeof command.latitude !== 'number' ||
    !Number.isFinite(command.latitude) ||
    Math.abs(command.latitude) > 90 ||
    typeof command.longitude !== 'number' ||
    !Number.isFinite(command.longitude) ||
    Math.abs(command.longitude) > 180
  )
    return 'INVALID_PAYLOAD';
  if (
    command.action === 'configure' &&
    (typeof command.cruiseSpeedKt !== 'number' ||
      !Number.isFinite(command.cruiseSpeedKt) ||
      command.cruiseSpeedKt < 0 ||
      command.cruiseSpeedKt > 30 ||
      typeof command.trueWindDirDeg !== 'number' ||
      !Number.isFinite(command.trueWindDirDeg) ||
      command.trueWindDirDeg < 0 ||
      command.trueWindDirDeg >= 360 ||
      typeof command.trueWindSpeedKt !== 'number' ||
      !Number.isFinite(command.trueWindSpeedKt) ||
      command.trueWindSpeedKt < 0 ||
      command.trueWindSpeedKt > 100)
  )
    return 'INVALID_PAYLOAD';
  return null;
}
