import { TestBed } from '@angular/core/testing';
import { APP_ENVIRONMENT, buildEnvironment } from '../../core/config/app-environment.token';
import { SignalKClientService } from './signalk-client.service';

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 1;
  onopen?: (event: unknown) => void;
  onclose?: (event: unknown) => void;
  constructor() {
    FakeSocket.all.push(this);
  }
  close(): void {
    this.readyState = 3;
  }
}

describe('SignalKClientService reconnection', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([true, false])('reconnects once after the server closes (orderly: %s), not after disconnect', (wasClean) => {
    vi.useFakeTimers();
    FakeSocket.all = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    TestBed.configureTestingModule({ providers: [{ provide: APP_ENVIRONMENT, useValue: buildEnvironment('boat') }] });
    const client = TestBed.inject(SignalKClientService);
    const states: boolean[] = [];
    client.connected$.subscribe((connected) => states.push(connected));

    client.connect();
    FakeSocket.all[0]!.onopen?.({});
    FakeSocket.all[0]!.onclose?.({ wasClean });
    vi.advanceTimersByTime(3000);
    expect(FakeSocket.all).toHaveLength(2);
    FakeSocket.all[1]!.onopen?.({});
    expect(states).toEqual([false, true, false, true]);

    client.connect();
    expect(FakeSocket.all).toHaveLength(2);
    client.disconnect();
    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.all).toHaveLength(2);
  });
});
