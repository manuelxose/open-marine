import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { BehaviorSubject, firstValueFrom, of, throwError } from 'rxjs';
import { RouteService } from './route.service';
import { WaypointService, type MapWaypoint } from './waypoint.service';
import { RouteStoreService, type Route } from '../../../state/resources/route-store.service';

const wp = (id: string, patch: Partial<MapWaypoint> = {}): MapWaypoint => ({ id, name: id, lat: 42, lon: -8, createdAt: 0, ...patch });

describe('RouteService', () => {
  let waypoints: BehaviorSubject<MapWaypoint[]>;
  let routes: BehaviorSubject<Route[]>;
  let created: number;
  const routeStore = { createRoute: vi.fn(), updateRoute: vi.fn(), getRoute: vi.fn() };
  const createWaypoint = vi.fn();

  const setup = (order: string[] = []) => {
    if (order.length) localStorage.setItem('omi-route-order', JSON.stringify(order));
    TestBed.configureTestingModule({
      providers: [
        RouteService,
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: RouteStoreService, useValue: { ...routeStore, routes$: routes } },
        {
          provide: WaypointService,
          useValue: {
            waypoints$: waypoints.asObservable(),
            activeId$: new BehaviorSubject<string | null>(null).asObservable(),
            setActive: vi.fn(),
            createWaypoint,
            remove: vi.fn((id: string) => waypoints.next(waypoints.value.filter((entry) => entry.id !== id))),
          },
        },
      ],
    });
    return TestBed.inject(RouteService);
  };
  const ids = async (service: RouteService) =>
    (await firstValueFrom(service.orderedWaypoints$)).map((entry) => entry.id);

  beforeEach(() => {
    localStorage.clear();
    waypoints = new BehaviorSubject<MapWaypoint[]>([]);
    routes = new BehaviorSubject<Route[]>([]);
    created = 0;
    vi.resetAllMocks();
    // The store emits the new waypoint before it hands back its id.
    createWaypoint.mockImplementation((lat: number, lon: number, name?: string, generated = false) => {
      created += 1;
      const id = created === 1 ? 'new' : `new${created}`;
      waypoints.next([...waypoints.value, wp(id, { lat, lon, name: name ?? id, generated })]);
      return of(id);
    });
  });

  it('replaces the waypoints between the start and the destination without deleting the operator\'s', async () => {
    waypoints.next([wp('a'), wp('b'), wp('old', { generated: true }), wp('c')]);
    const service = setup(['a', 'b', 'old', 'c']);

    await firstValueFrom(service.replaceBetweenEnds([{ lat: 42.1, lon: -8.1 }, { lat: 42.2, lon: -8.2 }]));

    expect(await ids(service)).toEqual(['a', 'new', 'new2', 'c']);
    expect(waypoints.value.map((entry) => entry.id)).toEqual(['a', 'b', 'c', 'new', 'new2']);
  });

  it('leaves the route as it was when a point cannot be created', async () => {
    waypoints.next([wp('a'), wp('b'), wp('c')]);
    const service = setup(['a', 'b', 'c']);
    createWaypoint.mockImplementationOnce(createWaypoint.getMockImplementation()!)
      .mockImplementationOnce(() => throwError(() => new Error('refused')));

    await expect(firstValueFrom(service.replaceBetweenEnds([{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }]))).rejects.toThrow('refused');

    expect(await ids(service)).toEqual(['a', 'b', 'c']);
    expect(waypoints.value).toHaveLength(3);
  });

  it('inserts a waypoint on the leg after the given waypoint', async () => {
    waypoints.next([wp('a'), wp('b'), wp('c')]);
    const service = setup(['a', 'b', 'c']);

    service.insertWaypointAfter('a', 42.1, -8.1);

    expect(await ids(service)).toEqual(['a', 'new', 'b', 'c']);
  });

  it('keeps a saved order across a reload, even while the store is still empty', async () => {
    const service = setup(['c', 'a', 'b']);

    waypoints.next([wp('a'), wp('b'), wp('c')]);

    expect(await ids(service)).toEqual(['c', 'a', 'b']);
  });

  it('keeps the route when a waypoint is added before the others have loaded', async () => {
    const service = setup(['a', 'b', 'c']);
    service.appendWaypoint(42.1, -8.1);

    waypoints.next([wp('a'), wp('b'), wp('c'), wp('new')]);

    expect(await ids(service)).toEqual(['a', 'b', 'c', 'new']);
  });

  it('does not route through waypoints nobody added, and restores an undone deletion in place', async () => {
    waypoints.next([wp('a'), wp('b'), wp('c'), wp('marina')]);
    const service = setup(['a', 'b', 'c']);
    expect(await ids(service)).toEqual(['a', 'b', 'c']);

    waypoints.next([wp('a'), wp('c'), wp('marina')]);
    expect(await ids(service)).toEqual(['a', 'c']);
    waypoints.next([wp('a'), wp('c'), wp('marina'), wp('b')]);
    expect(await ids(service)).toEqual(['a', 'b', 'c']);

    service.toggleWaypoint('marina');
    service.toggleWaypoint('a');
    expect(await ids(service)).toEqual(['b', 'c', 'marina']);
  });

  it('loads a saved route as saved: reuses its waypoints, recreates moved or missing ones', async () => {
    waypoints.next([wp('a', { lat: 42 }), wp('moved', { lat: 50 })]);
    const service = setup();
    const route = {
      id: 'r1', name: 'Home', totalDistanceNm: 0,
      points: [{ lat: 42, lon: -8, waypointId: 'a' }, { lat: 43, lon: -8, waypointId: 'moved' }, { lat: 42, lon: -8, waypointId: 'a' }],
    } satisfies Route;
    routes.next([route]);

    await firstValueFrom(service.loadRoute(route));

    expect((await firstValueFrom(service.orderedWaypoints$)).map((entry) => [entry.id, entry.lat]))
      .toEqual([['a', 42], ['new', 43], ['new2', 42]]);
    expect(await firstValueFrom(service.unsaved$)).toBe(false);
    service.reverse();
    service.toggleWaypoint('a');
    expect(await firstValueFrom(service.unsaved$)).toBe(true);
  });

  it('creates the route on the first save and updates it afterwards', async () => {
    waypoints.next([wp('a'), wp('g', { generated: true })]);
    const service = setup(['a', 'g']);
    routeStore.createRoute.mockReturnValue(of('r1'));
    routeStore.updateRoute.mockReturnValue(of(undefined));
    routeStore.getRoute.mockReturnValue({ id: 'r1' });

    await firstValueFrom(service.saveRoute('Home'));
    expect(routeStore.createRoute).toHaveBeenCalledWith({
      name: 'Home',
      points: [{ lat: 42, lon: -8, name: 'a', waypointId: 'a' }, { lat: 42, lon: -8, name: 'g' }],
    });
    expect(await firstValueFrom(service.saveRoute('Home 2'))).toBe('r1');
    expect(routeStore.updateRoute).toHaveBeenCalledTimes(1);
  });
});
