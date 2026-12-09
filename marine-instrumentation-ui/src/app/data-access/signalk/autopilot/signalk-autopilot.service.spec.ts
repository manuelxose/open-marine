import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { EnvironmentStateService } from '../../../core/services/environment-state.service';
import { SignalKAutopilotService } from './signalk-autopilot.service';

const ENGAGE_URL = 'http://boat:3990/v2/api/vessels/self/autopilots/_default/engage';

describe('SignalKAutopilotService command token', () => {
  let service: SignalKAutopilotService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(EnvironmentStateService).updateEnv({
      signalKBaseUrl: 'http://boat:3000/signalk/v1/api',
      signalKWsUrl: 'ws://boat:3000/signalk/v1/stream',
      autopilotApiUrl: 'http://boat:3990',
      testBenchApiUrl: 'http://boat:4100',
      chartEngineApiUrl: 'http://boat:8088',
      weatherApiUrl: 'https://api.open-meteo.com/v1/forecast',
    });
    service = TestBed.inject(SignalKAutopilotService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('sends the stored token as a bearer header on commands', () => {
    service.setCommandToken('abc123');
    service.clearFault().subscribe();
    const req = http.expectOne(ENGAGE_URL.replace('engage', 'clearFault'));
    expect(req.request.headers.get('Authorization')).toBe('Bearer abc123');
    req.flush({ ok: true });
  });

  it('sends no Authorization header when no token is stored', () => {
    service.setCommandToken('');
    service.clearFault().subscribe();
    const req = http.expectOne(ENGAGE_URL.replace('engage', 'clearFault'));
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({ ok: true });
  });

  it('surfaces the 401 message instead of falling back to a local fake', () => {
    let error = '';
    service.clearFault().subscribe({ error: (e: Error) => (error = e.message) });
    http
      .expectOne(ENGAGE_URL.replace('engage', 'clearFault'))
      .flush({ error: 'autopilot token required' }, { status: 401, statusText: 'Unauthorized' });
    expect(error).toBe('autopilot token required');
  });
});
