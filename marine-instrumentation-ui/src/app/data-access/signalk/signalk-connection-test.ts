export type ConnectionTestStatus = 'idle' | 'testing' | 'success' | 'error';
export type ConnectionTestResult = 'connected' | 'timeout' | 'unreachable' | 'invalid-url';

export const CONNECTION_TEST_TIMEOUT_MS = 5000;

/** Normalizes a user-entered Signal K address into the delta-stream WebSocket URL. */
export function buildSignalKStreamUrl(raw: string): string {
  const base = raw.trim().replace(/\/+$/, '');
  if (base.includes('/signalk/')) return base;
  const wsBase = /^wss?:\/\//.test(base) ? base : `ws://${base}`;
  return `${wsBase}/signalk/v1/stream?subscribe=none`;
}

/** Opens (and immediately closes) a Signal K stream to check that the server is reachable. */
export function testSignalKConnection(
  rawUrl: string,
  timeoutMs = CONNECTION_TEST_TIMEOUT_MS,
): Promise<ConnectionTestResult> {
  return new Promise((resolve) => {
    let ws: WebSocket | null = null;
    const finish = (result: ConnectionTestResult) => {
      clearTimeout(timer);
      ws?.close();
      resolve(result);
    };
    const timer = setTimeout(() => finish('timeout'), timeoutMs);

    try {
      ws = new WebSocket(buildSignalKStreamUrl(rawUrl));
      ws.onopen = () => finish('connected');
      ws.onerror = () => finish('unreachable');
    } catch {
      finish('invalid-url');
    }
  });
}
