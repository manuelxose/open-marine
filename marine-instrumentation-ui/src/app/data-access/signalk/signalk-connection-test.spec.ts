import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSignalKStreamUrl, testSignalKConnection } from './signalk-connection-test';

describe('buildSignalKStreamUrl', () => {
  it('adds scheme and stream path to a bare host', () => {
    expect(buildSignalKStreamUrl('boat.local:3000/')).toBe(
      'ws://boat.local:3000/signalk/v1/stream?subscribe=none',
    );
  });

  it('keeps explicit ws(s) schemes and existing signalk paths', () => {
    expect(buildSignalKStreamUrl('wss://h:3000')).toBe('wss://h:3000/signalk/v1/stream?subscribe=none');
    expect(buildSignalKStreamUrl('ws://h:3000/signalk/v1/stream')).toBe('ws://h:3000/signalk/v1/stream');
  });
});

describe('testSignalKConnection', () => {
  afterEach(() => vi.unstubAllGlobals());

  const stubSocket = (behaviour: (ws: { onopen?: () => void; onerror?: () => void }) => void) => {
    class FakeSocket {
      onopen?: () => void;
      onerror?: () => void;
      close = vi.fn();
      constructor() {
        queueMicrotask(() => behaviour(this));
      }
    }
    vi.stubGlobal('WebSocket', FakeSocket);
  };

  it('resolves connected on open', async () => {
    stubSocket((ws) => ws.onopen?.());
    expect(await testSignalKConnection('h:3000')).toBe('connected');
  });

  it('resolves unreachable on error', async () => {
    stubSocket((ws) => ws.onerror?.());
    expect(await testSignalKConnection('h:3000')).toBe('unreachable');
  });

  it('resolves timeout when nothing happens', async () => {
    stubSocket(() => undefined);
    expect(await testSignalKConnection('h:3000', 10)).toBe('timeout');
  });

  it('resolves invalid-url when the constructor throws', async () => {
    vi.stubGlobal('WebSocket', function () {
      throw new Error('bad');
    });
    expect(await testSignalKConnection('h:3000')).toBe('invalid-url');
  });
});
