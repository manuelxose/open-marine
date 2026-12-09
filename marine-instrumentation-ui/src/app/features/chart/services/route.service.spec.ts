import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { RouteService } from './route.service';
import { WaypointService, type MapWaypoint } from './waypoint.service';

const wp = (id: string): MapWaypoint => ({ id, name: id, lat: 42, lon: -8, createdAt: 0 });

describe('RouteService', () => {
  let waypoints: BehaviorSubject<MapWaypoint[]>;

  const setup = () => {
    TestBed.configureTestingModule({
      providers: [
        RouteService,
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: WaypointService,
          useValue: {
            waypoints$: waypoints.asObservable(),
            activeId$: new BehaviorSubject<string | null>(null).asObservable(),
            // The store emits the new waypoint before it hands back its id.
            createWaypoint: vi.fn(() => {
              waypoints.next([...waypoints.value, wp('new')]);
              return new BehaviorSubject('new').asObservable();
            }),
          },
        },
      ],
    });
    return TestBed.inject(RouteService);
  };

  beforeEach(() => {
    localStorage.removeItem('omi-route-order');
    waypoints = new BehaviorSubject<MapWaypoint[]>([]);
  });

  it('inserts a waypoint on the leg after the given waypoint', async () => {
    waypoints.next([wp('a'), wp('b'), wp('c')]);
    const service = setup();

    service.insertWaypointAfter('a', 42.1, -8.1);

    const ordered = await firstValueFrom(service.orderedWaypoints$);
    expect(ordered.map((entry) => entry.id)).toEqual(['a', 'new', 'b', 'c']);
  });

  it('keeps a saved order across a reload, even while the store is still empty', async () => {
    localStorage.setItem('omi-route-order', JSON.stringify(['c', 'a', 'b']));
    const service = setup();

    waypoints.next([wp('a'), wp('b'), wp('c')]);

    const ordered = await firstValueFrom(service.orderedWaypoints$);
    expect(ordered.map((entry) => entry.id)).toEqual(['c', 'a', 'b']);
  });
});
