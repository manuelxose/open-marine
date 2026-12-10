import { Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { APP_ENVIRONMENT, buildEnvironment } from '../../../core/config/app-environment.token';
import { EnvironmentStateService } from '../../../core/services/environment-state.service';
import { AppToastService } from '../../../shared/components/app-toast/app-toast.service';
import { SignalKResourcesService, newResourceId } from './signalk-resources.service';

const BASE = 'http://boat:3000/signalk/v2/api/resources';
const CACHE = 'omi-signalk-resources:waypoints';
const PENDING = 'omi-signalk-resources-pending:waypoints';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('SignalKResourcesService', () => {
  let http: HttpTestingController;

  const setup = () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_ENVIRONMENT, useValue: buildEnvironment('boat') },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(SignalKResourcesService);
  };
  const offline = (url: string) => http.expectOne(url).error(new ProgressEvent('error'));
  const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;

  beforeEach(() => localStorage.clear());
  afterEach(() => http.verify());

  it('makes ids Signal K accepts', () => {
    setup();
    expect(newResourceId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('queues an offline write, replays it and keeps it through the next load', () => {
    const service = setup();
    let saved = false;
    service.setResource('waypoints', A, { name: 'Offline' }).subscribe(() => (saved = true));
    offline(`${BASE}/waypoints/${A}`);
    expect(saved).toBe(true);
    expect(service.pendingCount()).toBe(1);

    let loaded: unknown;
    service.getResources('waypoints').subscribe((resources) => (loaded = resources));
    const replay = http.expectOne(`${BASE}/waypoints/${A}`);
    expect(replay.request.method).toBe('PUT');
    expect(replay.request.body).toEqual({ name: 'Offline' });
    replay.flush({});
    http.expectOne(`${BASE}/waypoints`).flush({ [A]: { name: 'Offline' }, [B]: { name: 'Other' } });
    expect(Object.keys(loaded as object)).toEqual([A, B]);
    expect(service.pendingCount()).toBe(0);
  });

  it('never loses a queued change the server does not take', () => {
    localStorage.setItem(CACHE, JSON.stringify({ [A]: { name: 'Mine' } }));
    localStorage.setItem(PENDING, JSON.stringify({ [A]: 'put', [B]: 'delete' }));
    const service = setup();
    let loaded: unknown;
    service.getResources('waypoints').subscribe((resources) => (loaded = resources));
    http.expectOne(`${BASE}/waypoints/${A}`).flush({}, { status: 403, statusText: 'Forbidden' });
    http.expectOne(`${BASE}/waypoints/${B}`).flush({}, { status: 500, statusText: 'Error' });
    http.expectOne(`${BASE}/waypoints`).flush({ [B]: { name: 'Deleted here' } });
    expect(loaded).toEqual({ [A]: { name: 'Mine' } });
    expect(service.pendingCount()).toBe(2);
  });

  it('reports a refused write instead of keeping it as if saved', () => {
    const service = setup();
    let status: number | undefined;
    service.setResource('waypoints', A, {}).subscribe({ error: (err) => (status = err.status) });
    http.expectOne(`${BASE}/waypoints/${A}`).flush({}, { status: 400, statusText: 'Bad Request' });
    expect(status).toBe(400);
    expect(stored(CACHE)).toEqual({});
    expect(service.pendingCount()).toBe(0);
  });

  it('does not wait for a dead server on every write', () => {
    const service = setup();
    service.setResource('waypoints', A, {}).subscribe();
    offline(`${BASE}/waypoints/${A}`);
    service.setResource('waypoints', B, {}).subscribe();
    http.expectNone(`${BASE}/waypoints/${B}`);
    expect(service.pendingCount()).toBe(2);
  });

  it('gives offline resources of earlier versions a valid id and queues them', () => {
    localStorage.setItem(CACHE, JSON.stringify({ [`local-waypoints-${A}`]: { name: 'Old' } }));
    const service = setup();
    expect(stored(CACHE)).toEqual({ [A]: { name: 'Old' } });
    expect(stored(PENDING)).toEqual({ [A]: 'put' });
    expect(service.pendingCount()).toBe(1);
  });

  it('does not let a queued deletion overtake its undo', () => {
    localStorage.setItem(CACHE, JSON.stringify({ [A]: { name: 'A' } }));
    localStorage.setItem(PENDING, JSON.stringify({ [A]: 'put', [B]: 'delete' }));
    const service = setup();
    service.flush('waypoints').subscribe();
    service.setResource('waypoints', B, { name: 'Undone' }).subscribe();

    const sent: string[] = [];
    for (let open = http.match(() => true); open.length > 0; open = http.match(() => true)) {
      for (const { request } of open) if (request.url.endsWith(B)) sent.push(request.method);
      open.forEach((request) => request.flush({}));
    }
    expect(sent.at(-1)).toBe('PUT');
    expect(stored(CACHE)).toHaveProperty(B);
    expect(service.pendingCount()).toBe(0);
  });

  it('keeps what is saved while the list is being read', () => {
    const service = setup();
    const save = () => http.match(`${BASE}/waypoints/${A}`).forEach((request) => request.flush({}));
    service.getResources('waypoints').subscribe();
    const list = http.expectOne(`${BASE}/waypoints`);
    service.setResource('waypoints', A, { name: 'New' }).subscribe();
    save();
    list.flush({});
    save();
    expect(stored(CACHE)).toEqual({ [A]: { name: 'New' } });
  });

  it('gives the turn to the next request when one is cancelled', () => {
    const service = setup();
    service.getResources('waypoints').subscribe();
    const list = http.expectOne(`${BASE}/waypoints`);
    service.setResource('waypoints', A, {}).subscribe().unsubscribe();
    service.setResource('waypoints', B, {}).subscribe();
    http.expectNone(`${BASE}/waypoints/${B}`);
    list.flush({});
    http.expectOne(`${BASE}/waypoints/${B}`).flush({});
  });

  it('keeps the changes queued by another tab', () => {
    const tab1 = setup();
    const tab2 = runInInjectionContext(TestBed.inject(Injector), () => new SignalKResourcesService());
    tab1.setResource('waypoints', A, {}).subscribe();
    offline(`${BASE}/waypoints/${A}`);
    tab2.setResource('waypoints', B, {}).subscribe();
    offline(`${BASE}/waypoints/${B}`);
    expect(stored(PENDING)).toEqual({ [A]: 'put', [B]: 'put' });
    tab2.ngOnDestroy();
  });

  it('tells the operator once when a queued change is refused, and again on request', () => {
    localStorage.setItem(CACHE, JSON.stringify({ [A]: { name: 'Mine' } }));
    localStorage.setItem(PENDING, JSON.stringify({ [A]: 'put' }));
    const service = setup();
    const toasts = TestBed.inject(AppToastService).toasts;
    const refuse = () => {
      service.flush('waypoints').subscribe();
      http.expectOne(`${BASE}/waypoints/${A}`).flush({ message: 'Bad waypoint' }, { status: 400, statusText: 'Bad Request' });
    };
    refuse();
    expect(toasts().map((toast) => toast.message)).toEqual([expect.stringContaining('Bad waypoint')]);
    refuse();
    expect(toasts()).toHaveLength(1);
    expect(service.pendingCount()).toBe(1);
    expect(service.refusedCount()).toBe(1);
    service.forgetRefusals();
    refuse();
    expect(toasts()).toHaveLength(2);
  });

  it('follows the host found after boot', () => {
    const service = setup();
    TestBed.inject(EnvironmentStateService).updateEnv(buildEnvironment('pi'));
    service.getResources('routes').subscribe();
    http.expectOne('http://pi:3000/signalk/v2/api/resources/routes').flush({});
  });
});
