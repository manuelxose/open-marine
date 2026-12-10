import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { APP_ENVIRONMENT, buildEnvironment } from '../../core/config/app-environment.token';
import { SignalKClientService } from '../../data-access/signalk/signalk-client.service';
import { TrackStoreService } from './track-store.service';

const TRACKS = 'http://boat:3000/signalk/v2/api/resources/tracks';
const track = { name: 'T', feature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-8, 42], [-8, 43]] }, properties: {} } };

describe('TrackStoreService', () => {
  const connected$ = new BehaviorSubject(false);
  let http: HttpTestingController;
  let store: TrackStoreService;

  beforeEach(() => {
    localStorage.clear();
    connected$.next(false);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_ENVIRONMENT, useValue: buildEnvironment('boat') },
        { provide: SignalKClientService, useValue: { connected$ } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(TrackStoreService);
  });

  afterEach(() => http.verify());

  it('sends a track saved offline when the connection comes back', async () => {
    http.expectOne(TRACKS).flush({});
    store.addTrack(track).subscribe();
    const save = http.expectOne((request) => request.method === 'PUT');
    save.error(new ProgressEvent('error'));

    connected$.next(true);
    const resent = http.expectOne(save.request.url);
    expect(resent.request.body).toEqual(track);
    resent.flush({});
    http.expectOne(TRACKS).flush({ [save.request.url.split('/').pop()!]: track });
    expect(await firstValueFrom(store.tracks$)).toHaveLength(1);
  });

  it('keeps a deletion made while the list is being read', async () => {
    http.expectOne(TRACKS).flush({ a: track });
    connected$.next(true);
    const list = http.expectOne(TRACKS);
    store.deleteTrack('a');
    list.flush({ a: track });
    http.expectOne(`${TRACKS}/a`).flush({});
    expect(await firstValueFrom(store.tracks$)).toEqual([]);
  });
});
