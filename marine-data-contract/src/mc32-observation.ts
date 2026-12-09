/** Interchange contract for isolated observation integration, not an identity authority. */
export const MC32_OBSERVATION_CONTRACT = 'org.openmarine.mc32.observation';
export const MC32_OBSERVATION_VERSION = '1.0';
export const MC32_OBSERVATION_UNITS = Object.freeze({ heading: 'rad', speed: 'm/s' } as const);

const exactKeys = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));
const identifier = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 128;
const version = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 16 && /^(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value);
const capabilities = (value: unknown): value is (keyof typeof MC32_OBSERVATION_UNITS)[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= Object.keys(MC32_OBSERVATION_UNITS).length &&
  value.every((kind) => typeof kind === 'string' && Object.hasOwn(MC32_OBSERVATION_UNITS, kind)) &&
  new Set(value).size === value.length;

export function negotiateMc32Observation(application: unknown, device: unknown): string | null {
  if (
    !exactKeys(application, ['version', 'capabilities']) ||
    !exactKeys(device, ['deviceId', 'sourceId', 'versions', 'capabilities']) ||
    !identifier(device.deviceId) ||
    !identifier(device.sourceId) ||
    !version(application.version) ||
    !Array.isArray(device.versions) ||
    device.versions.length === 0 ||
    device.versions.some((item) => !version(item)) ||
    new Set(device.versions).size !== device.versions.length
  )
    return 'MALFORMED_NEGOTIATION';
  if (
    application.version !== MC32_OBSERVATION_VERSION ||
    !device.versions.includes(MC32_OBSERVATION_VERSION)
  )
    return 'INCOMPATIBLE_VERSION';
  if (!capabilities(application.capabilities) || !capabilities(device.capabilities))
    return 'UNKNOWN_CAPABILITY';
  if (!application.capabilities.some((kind) => (device.capabilities as string[]).includes(kind)))
    return 'NO_COMMON_CAPABILITY';
  return null;
}

/** Shape and values only. The receiver must separately authenticate identity, freshness and replay. */
export function validateMc32Observation(value: unknown): string | null {
  const fields = ['version', 'id', 'deviceId', 'sourceId', 'kind', 'value', 'unit', 'observedAt'];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'MALFORMED';
  const sample = value as Record<string, unknown>;
  if (Object.keys(sample).some((key) => !fields.includes(key))) return 'UNKNOWN_FIELD';
  if (fields.some((key) => !Object.hasOwn(sample, key))) return 'MISSING_FIELD';
  if (sample.version !== MC32_OBSERVATION_VERSION) return 'UNSUPPORTED_VERSION';
  if (!identifier(sample.id)) return 'INVALID_ID';
  if (!identifier(sample.deviceId)) return 'UNKNOWN_DEVICE';
  if (!identifier(sample.sourceId)) return 'UNKNOWN_SOURCE';
  if (
    typeof sample.kind !== 'string' ||
    !Object.hasOwn(MC32_OBSERVATION_UNITS, sample.kind) ||
    sample.unit !== MC32_OBSERVATION_UNITS[sample.kind as keyof typeof MC32_OBSERVATION_UNITS]
  )
    return 'UNSUPPORTED_UNIT';
  if (
    typeof sample.value !== 'number' ||
    !Number.isFinite(sample.value) ||
    (sample.kind === 'heading' && (sample.value < 0 || sample.value >= 2 * Math.PI)) ||
    (sample.kind === 'speed' && sample.value < 0)
  )
    return 'INVALID_VALUE';
  if (
    typeof sample.observedAt !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(sample.observedAt)
  )
    return 'INVALID_TIMESTAMP';
  const timestamp = Date.parse(sample.observedAt);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== sample.observedAt)
    return 'INVALID_TIMESTAMP';
  return null;
}
