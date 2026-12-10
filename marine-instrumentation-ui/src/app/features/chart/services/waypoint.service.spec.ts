import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { BehaviorSubject, firstValueFrom, of } from 'rxjs';
import { WaypointService } from './waypoint.service';
import { WaypointStoreService, type Waypoint } from '../../../state/resources/waypoint-store.service';
import { SignalKCourseService, type ActiveCourse } from '../../../data-access/signalk/course/signalk-course.service';

describe('WaypointService', () => {
  let waypoints: BehaviorSubject<Waypoint[]>;
  let course: BehaviorSubject<ActiveCourse | null>;
  const updateWaypoint = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    updateWaypoint.mockReset();
    waypoints = new BehaviorSubject<Waypoint[]>([
      { id: 'wp-1', name: 'Home', position: { latitude: 1, longitude: 2 }, timestamp: '2026-01-29T10:00:00.000Z' },
      { id: 'wp-2', name: 'WR 01', type: 'route-point', position: { latitude: 3, longitude: 4 } },
    ]);
    course = new BehaviorSubject<ActiveCourse | null>(null);
    TestBed.configureTestingModule({
      providers: [
        WaypointService,
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: SignalKCourseService, useValue: { course$: course } },
        {
          provide: WaypointStoreService,
          useValue: {
            waypoints$: waypoints.asObservable(),
            createWaypoint: vi.fn().mockReturnValue(of('wp-3')),
            getWaypoint: (id: string) => waypoints.value.find((wp) => wp.id === id),
            updateWaypoint,
            deleteWaypoint: vi.fn(),
          },
        },
      ],
    });
  });

  it('maps resource waypoints to chart waypoints', async () => {
    const mapped = await firstValueFrom(TestBed.inject(WaypointService).waypoints$);

    expect(mapped).toEqual([
      { id: 'wp-1', name: 'Home', lat: 1, lon: 2, createdAt: Date.parse('2026-01-29T10:00:00.000Z') },
      { id: 'wp-2', name: 'WR 01', lat: 3, lon: 4, createdAt: 0, generated: true },
    ]);
  });

  it('makes the destination the active waypoint when it changes, not on every update', async () => {
    const service = TestBed.inject(WaypointService);
    const at = (latitude: number, longitude: number): ActiveCourse => ({ activeRoute: null, nextPoint: { position: { latitude, longitude } } });

    course.next(at(1, 2));
    expect(await firstValueFrom(service.activeId$)).toBe('wp-1');
    service.setActive('wp-2');
    course.next(at(1, 2));
    expect(await firstValueFrom(service.activeId$)).toBe('wp-2');
  });

  it('writes a rename only when the name changes, and keeps a point the operator named', () => {
    const service = TestBed.inject(WaypointService);
    service.renameWaypoint('wp-2', ' WR 01 ');
    expect(updateWaypoint).not.toHaveBeenCalled();
    service.renameWaypoint('wp-2', 'Cape');
    expect(updateWaypoint).toHaveBeenCalledWith('wp-2', { name: 'Cape', type: 'waypoint' });
  });
});
