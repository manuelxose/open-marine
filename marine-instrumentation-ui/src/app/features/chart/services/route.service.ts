import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable, combineLatest, concat, map, of, shareReplay, throwError, toArray } from 'rxjs';
import { WaypointService, type MapWaypoint } from './waypoint.service';
import { bearingDistanceNm } from '../../../core/calculations/navigation';

export interface MapRouteLeg {
  from: MapWaypoint;
  to: MapWaypoint;
  bearingDeg: number;
  distanceNm: number;
}

const ORDER_STORAGE_KEY = 'omi-route-order';
const PLAN_STORAGE_KEY = 'omi-route-plan';

/** Planning inputs for ETAs when not under way: boat speed and an optional future departure. */
export interface RoutePlan {
  speedKn: number;
  /** ISO time; null = leave now. */
  departure: string | null;
}

const DEFAULT_PLAN: RoutePlan = { speedKn: 5, departure: null };

const arraysEqual = (left: string[], right: string[]): boolean => {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((value, index) => value === right[index]);
};

@Injectable({
  providedIn: 'root',
})
export class RouteService {
  private readonly waypointService = inject(WaypointService);
  private readonly storageEnabled = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly orderSubject = new BehaviorSubject<string[]>(this.restoreOrder());
  private waypointsCache: MapWaypoint[] = [];

  readonly order$ = this.orderSubject.asObservable();
  private readonly planSubject = new BehaviorSubject<RoutePlan>(this.restorePlan());
  readonly plan$ = this.planSubject.asObservable();

  readonly orderedWaypoints$ = combineLatest([this.waypointService.waypoints$, this.order$]).pipe(
    map(([waypoints, order]) => {
      const byId = new Map(waypoints.map((wp) => [wp.id, wp]));
      const ordered = order
        .map((id) => byId.get(id))
        .filter((waypoint): waypoint is MapWaypoint => !!waypoint);

      const missing = waypoints.filter((wp) => !order.includes(wp.id));
      return [...ordered, ...missing];
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly activeLeg$ = combineLatest([
    this.orderedWaypoints$,
    this.waypointService.activeId$,
  ]).pipe(
    map(([waypoints, activeId]) => {
      if (!activeId) {
        return null;
      }
      const index = waypoints.findIndex((wp) => wp.id === activeId);
      if (index < 0 || index >= waypoints.length - 1) {
        return null;
      }
      const from = waypoints[index];
      const to = waypoints[index + 1];
      if (!from || !to) {
        return null;
      }
      const nav = bearingDistanceNm({ lat: from.lat, lon: from.lon }, { lat: to.lat, lon: to.lon });
      return {
        from,
        to,
        bearingDeg: nav.bearingDeg,
        distanceNm: nav.distanceNm,
      } satisfies MapRouteLeg;
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  constructor() {
    this.waypointService.waypoints$.subscribe((waypoints) => {
      this.waypointsCache = waypoints;
      const ids = waypoints.map((wp) => wp.id);
      // Keep the saved order while the store is still empty (first load), prune it afterwards.
      const current = waypoints.length === 0
        ? this.orderSubject.value
        : this.orderSubject.value.filter((id) => ids.includes(id));
      const missing = ids.filter((id) => !current.includes(id));
      const next = [...current, ...missing];
      if (!arraysEqual(this.orderSubject.value, next)) {
        this.orderSubject.next(next);
      }
    });
    // The order is only kept here (Signal K waypoints have none), so it must survive a reload.
    this.order$.subscribe((order) => {
      if (this.storageEnabled) localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(order));
    });
  }

  /** Adds a waypoint on the leg that starts at waypoint `afterId`. */
  insertWaypointAfter(afterId: string, lat: number, lon: number): void {
    this.waypointService.createWaypoint(lat, lon).subscribe({
      next: (id) => {
        const order = this.orderSubject.value.filter((entry) => entry !== id);
        const after = order.indexOf(afterId);
        const at = after >= 0 ? after + 1 : order.length;
        this.reorderWaypoints([...order.slice(0, at), id, ...order.slice(at)]);
      },
      error: (err) => console.error('Failed to insert waypoint', err),
    });
  }

  /** Replaces the waypoints between the route's first and last with `points` (weather routing); emits once done. */
  replaceBetweenEnds(points: Array<{ lat: number; lon: number }>): Observable<void> {
    const order = this.orderSubject.value;
    if (order.length < 2) return throwError(() => new Error('The route needs a start and a destination'));
    const first = order[0]!;
    const last = order[order.length - 1]!;
    for (const id of order.slice(1, -1)) this.waypointService.remove(id);
    if (points.length === 0) return of(undefined);
    // One at a time so the default names and the store stay in order.
    return concat(...points.map((p, i) =>
      this.waypointService.createWaypoint(p.lat, p.lon, `WR ${String(i + 1).padStart(2, '0')}`))).pipe(
      toArray(),
      map((ids) => this.reorderWaypoints([first, ...ids, last])),
    );
  }

  setPlan(patch: Partial<RoutePlan>): void {
    const next = { ...this.planSubject.value, ...patch };
    if (!(next.speedKn > 0 && next.speedKn <= 60)) return;
    if (next.departure !== null && !Number.isFinite(Date.parse(next.departure))) return;
    this.planSubject.next(next);
    if (this.storageEnabled) localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(next));
  }

  private restorePlan(): RoutePlan {
    if (!this.storageEnabled) return DEFAULT_PLAN;
    try {
      const saved = JSON.parse(localStorage.getItem(PLAN_STORAGE_KEY) ?? 'null') as Partial<RoutePlan> | null;
      return {
        speedKn: typeof saved?.speedKn === 'number' && saved.speedKn > 0 && saved.speedKn <= 60 ? saved.speedKn : DEFAULT_PLAN.speedKn,
        departure: typeof saved?.departure === 'string' && Number.isFinite(Date.parse(saved.departure)) ? saved.departure : null,
      };
    } catch {
      return DEFAULT_PLAN;
    }
  }

  private restoreOrder(): string[] {
    if (!this.storageEnabled) return [];
    try {
      const saved = JSON.parse(localStorage.getItem(ORDER_STORAGE_KEY) ?? '[]') as unknown;
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  }

  reorderWaypoints(ids: string[]): void {
    const knownIds = this.waypointsCache.map((wp) => wp.id);
    const filtered = ids.filter((id) => knownIds.includes(id));
    const missing = knownIds.filter((id) => !filtered.includes(id));
    const next = [...filtered, ...missing];
    if (!arraysEqual(this.orderSubject.value, next)) {
      this.orderSubject.next(next);
    }
  }
}
