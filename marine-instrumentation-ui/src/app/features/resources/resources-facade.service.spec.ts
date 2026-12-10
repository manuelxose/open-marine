import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom, of } from 'rxjs';
import { APP_ENVIRONMENT, buildEnvironment } from '../../core/config/app-environment.token';
import { SignalKAutopilotService } from '../../data-access/signalk/autopilot/signalk-autopilot.service';
import { AppToastService } from '../../shared/components/app-toast/app-toast.service';
import { ResourcesFacadeService } from './resources-facade.service';
import { GpxParser } from './utils/gpx-parser';

const API = 'http://boat:3000/signalk/v2/api';
const A = '11111111-1111-4111-8111-111111111111';
const R = '33333333-3333-4333-8333-333333333333';
const point = (lon: number, lat: number, properties = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties });

describe('ResourcesFacadeService', () => {
  let http: HttpTestingController;
  let facade: ResourcesFacadeService;
  const engage = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    engage.mockReset().mockReturnValue(of(undefined));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_ENVIRONMENT, useValue: buildEnvironment('boat') },
        { provide: SignalKAutopilotService, useValue: { engage } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    facade = TestBed.inject(ResourcesFacadeService);
    http.expectOne(`${API}/resources/waypoints`).flush({
      [A]: { name: 'A', type: 'anchorage', $source: 'x', timestamp: '2026-01-01T00:00:00Z', feature: point(-8, 42, { owner: 'other app' }) },
    });
    http.expectOne(`${API}/resources/routes`).flush({
      [R]: { name: 'R', feature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-8, 42], [-8, 43]] }, properties: { coordinatesMeta: [{ href: `/resources/waypoints/${A}` }, { name: 'B' }] } } },
    });
    http.expectOne(`${API}/resources/tracks`).flush({}, { status: 404, statusText: 'Not Found' });
  });

  it('does not engage the autopilot when Signal K did not take the destination', () => {
    for (const fail of [
      (): void => http.expectOne(`${API}/vessels/self/navigation/course/destination`).error(new ProgressEvent('error')),
      (): void => http.expectOne(`${API}/vessels/self/navigation/course/destination`)
        .flush({ message: 'Unable to retrieve vessel position!' }, { status: 400, statusText: 'Bad Request' }),
    ]) {
      facade.navigateToWaypoint(A);
      fail();
    }
    expect(engage).not.toHaveBeenCalled();
    expect(TestBed.inject(AppToastService).toasts().at(-1)?.message).toContain('Unable to retrieve vessel position!');

    facade.navigateToWaypoint(A);
    http.expectOne(`${API}/vessels/self/navigation/course/destination`).flush({});
    expect(engage).toHaveBeenCalledWith('route');
  });

  it('edits a waypoint without dropping what other apps stored, and puts it back if refused', async () => {
    facade.updateWaypoint(A, { name: 'A2', lat: 42.5, lon: -8.5, description: '', icon: 'anchor', color: '' });
    const request = http.expectOne(`${API}/resources/waypoints/${A}`);
    expect(request.request.body).toEqual({
      name: 'A2', description: '', type: 'anchorage', feature: point(-8.5, 42.5, { owner: 'other app', icon: 'anchor' }),
    });
    request.flush({}, { status: 403, statusText: 'Forbidden' });
    expect((await firstValueFrom(facade.waypoints$))[0]!.name).toBe('A');
  });

  it('saves an edited route with its new length and keeps the link to its waypoints', async () => {
    const route = (await firstValueFrom(facade.routes$))[0]!;
    expect(route.points).toEqual([{ lat: 42, lon: -8, waypointId: A }, { lat: 43, lon: -8, name: 'B' }]);
    expect(route.totalDistanceNm).toBeCloseTo(60, 0);

    facade.updateRoute(R, { name: 'R', points: [...route.points, { lat: 44, lon: -8, name: 'C' }] });
    const request = http.expectOne(`${API}/resources/routes/${R}`);
    expect(request.request.body.feature.properties.coordinatesMeta).toEqual([{ href: `/resources/waypoints/${A}` }, { name: 'B' }, { name: 'C' }]);
    request.flush({});
    expect((await firstValueFrom(facade.routes$))[0]!.totalDistanceNm).toBeCloseTo(120, 0);
  });

  it('imports waypoints, routes and tracks from GPX and skips waypoints already here', async () => {
    const gpx = GpxParser.parse(`<gpx>
      <wpt lat="42" lon="-8"><name>A</name></wpt><wpt lat="41" lon="-8"><name>New</name></wpt><wpt lat="95" lon="0"/>
      <rte><rtept lat="1" lon="1"><name>P1</name></rtept><rtept lat="2" lon="2"/></rte>
      <trk><name>T</name><trkseg><trkpt lat="1" lon="1"/><trkpt lat="2" lon="2"/></trkseg></trk></gpx>`);
    expect(gpx.waypoints).toHaveLength(2);
    expect(gpx.routes[0]!.name).toBeUndefined();

    facade.importGpx(gpx);
    const put = (type: string) => http.expectOne((req) => req.method === 'PUT' && req.url.startsWith(`${API}/resources/${type}/`));
    const waypoint = put('waypoints');
    expect(waypoint.request.body.name).toBe('New');
    waypoint.flush({});
    put('routes').flush({});
    put('tracks').flush({}, { status: 404, statusText: 'Not Found' });

    expect(await firstValueFrom(facade.waypoints$)).toHaveLength(2);
    expect(await firstValueFrom(facade.routes$)).toHaveLength(2);
    expect(await firstValueFrom(facade.tracks$)).toHaveLength(1);
    expect(TestBed.inject(AppToastService).toasts().at(-1)?.message).toContain('3/4');
  });
});
