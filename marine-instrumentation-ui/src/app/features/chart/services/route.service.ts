import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable, catchError, combineLatest, concatMap, from, map, of, shareReplay, tap, throwError, toArray } from 'rxjs';
import { WaypointService, type MapWaypoint } from './waypoint.service';
import { RouteStoreService, type Route } from '../../../state/resources/route-store.service';
import type { RoutePoint } from '../../../data-access/signalk/resources/resource.models';
import { bearingDistanceNm } from '../../../core/calculations/navigation';

export interface MapRouteLeg {
  from: MapWaypoint;
  to: MapWaypoint;
  bearingDeg: number;
  distanceNm: number;
}

const ORDER_STORAGE_KEY = 'omi-route-order';
const LOADED_STORAGE_KEY = 'omi-route-loaded';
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

const samePlace = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): boolean =>
  Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lon - b.lon) < 1e-6;

/**
 * The route being worked on in the chart: an ordered pick of waypoints, kept on this device. Saving it
 * writes a Signal K route; loading one brings its points back.
 */
@Injectable({
  providedIn: 'root',
})
export class RouteService {
  private readonly waypointService = inject(WaypointService);
  private readonly routeStore = inject(RouteStoreService);
  private readonly storageEnabled = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly orderSubject = new BehaviorSubject<string[]>(this.restoreOrder());
  private readonly loadedIdSubject = new BehaviorSubject<string | null>(
    this.storageEnabled ? localStorage.getItem(LOADED_STORAGE_KEY) : null,
  );
  private waypointsCache: MapWaypoint[] = [];

  /** May hold ids of waypoints that are not loaded yet or were just deleted (undo puts them back in place). */
  readonly order$ = this.orderSubject.asObservable();
  private readonly planSubject = new BehaviorSubject<RoutePlan>(this.restorePlan());
  readonly plan$ = this.planSubject.asObservable();

  readonly orderedWaypoints$ = combineLatest([this.waypointService.waypoints$, this.order$]).pipe(
    map(([waypoints, order]) => {
      const byId = new Map(waypoints.map((wp) => [wp.id, wp]));
      return order
        .map((id) => byId.get(id))
        .filter((waypoint): waypoint is MapWaypoint => !!waypoint);
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** The saved route this one came from; null while it has never been saved. */
  readonly loadedRoute$ = combineLatest([this.loadedIdSubject, this.routeStore.routes$]).pipe(
    map(([id, routes]) => routes.find((route) => route.id === id) ?? null),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** True when the saved route differs from what is on the chart. */
  readonly unsaved$ = combineLatest([this.orderedWaypoints$, this.loadedRoute$]).pipe(
    map(([waypoints, saved]) => !saved
      ? waypoints.length > 0
      : waypoints.length !== saved.points.length || waypoints.some((wp, index) => !samePlace(wp, saved.points[index]!))),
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
    this.waypointService.waypoints$.subscribe((waypoints) => (this.waypointsCache = waypoints));
    // The order is only kept here until the route is saved, so it must survive a reload.
    this.order$.subscribe((order) => {
      if (this.storageEnabled) localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(order));
    });
    this.loadedIdSubject.subscribe((id) => {
      if (!this.storageEnabled) return;
      if (id) localStorage.setItem(LOADED_STORAGE_KEY, id);
      else localStorage.removeItem(LOADED_STORAGE_KEY);
    });
  }

  /** Adds a waypoint at the end of the route and makes it the active one. */
  appendWaypoint(lat: number, lon: number): void {
    this.waypointService.createWaypoint(lat, lon).subscribe({
      next: (id) => {
        this.reorderWaypoints([...this.orderSubject.value, id]);
        this.waypointService.setActive(id);
      },
      error: () => undefined, // reported by the store
    });
  }

  /** Adds a waypoint on the leg that starts at waypoint `afterId`. */
  insertWaypointAfter(afterId: string, lat: number, lon: number): void {
    this.waypointService.createWaypoint(lat, lon).subscribe({
      next: (id) => {
        const order = this.orderSubject.value;
        const after = order.indexOf(afterId);
        const at = after >= 0 ? after + 1 : order.length;
        this.reorderWaypoints([...order.slice(0, at), id, ...order.slice(at)]);
      },
      error: () => undefined, // reported by the store
    });
  }

  /** Puts a waypoint at the end of the route, or takes it out (the waypoint itself stays). */
  toggleWaypoint(id: string): void {
    const order = this.orderSubject.value;
    this.reorderWaypoints(order.includes(id) ? order.filter((entry) => entry !== id) : [...order, id]);
  }

  reverse(): void {
    this.reorderWaypoints([...this.orderSubject.value].reverse());
  }

  /** Empties the chart's route. Waypoints and saved routes stay. */
  clear(): void {
    this.replaceOrder([]);
    this.loadedIdSubject.next(null);
  }

  /** Brings a saved route to the chart exactly as saved, even if a waypoint it used has since moved. */
  loadRoute(route: Route): Observable<void> {
    return this.resolvePoints(route.points).pipe(
      map((ids) => {
        this.replaceOrder(ids);
        this.loadedIdSubject.next(route.id);
      }),
    );
  }

  /** Saves the chart's route: updates the one it was loaded from, else creates it. Emits its id. */
  saveRoute(name: string): Observable<string> {
    const points = this.currentWaypoints().map((wp): RoutePoint => ({
      lat: wp.lat,
      lon: wp.lon,
      name: wp.name,
      ...(wp.generated ? {} : { waypointId: wp.id }),
    }));
    if (points.length < 2) return throwError(() => new Error('A route needs two waypoints'));
    const loadedId = this.loadedIdSubject.value;
    if (loadedId && this.routeStore.getRoute(loadedId)) {
      return this.routeStore.updateRoute(loadedId, { name, points }).pipe(map(() => loadedId));
    }
    return this.routeStore.createRoute({ name, points }).pipe(tap((id) => this.loadedIdSubject.next(id)));
  }

  /** Replaces the waypoints between the route's first and last with `points` (weather routing); emits once done. */
  replaceBetweenEnds(points: Array<{ lat: number; lon: number }>): Observable<void> {
    const order = this.currentIds();
    if (order.length < 2) return throwError(() => new Error('The route needs a start and a destination'));
    const first = order[0]!;
    const last = order[order.length - 1]!;
    return this.resolvePoints(points.map((point, i) => ({ ...point, name: `WR ${String(i + 1).padStart(2, '0')}` }))).pipe(
      map((ids) => this.replaceOrder([first, ...ids, last])),
    );
  }

  setPlan(patch: Partial<RoutePlan>): void {
    const next = { ...this.planSubject.value, ...patch };
    if (!(next.speedKn > 0 && next.speedKn <= 60)) return;
    if (next.departure !== null && !Number.isFinite(Date.parse(next.departure))) return;
    this.planSubject.next(next);
    if (this.storageEnabled) localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(next));
  }

  reorderWaypoints(ids: string[]): void {
    // Ids that are not loaded yet stay: dropping them would lose the route when editing right after a reload.
    const next = [...new Set(ids)];
    if (!arraysEqual(this.orderSubject.value, next)) {
      this.orderSubject.next(next);
    }
  }

  private currentWaypoints(): MapWaypoint[] {
    const byId = new Map(this.waypointsCache.map((wp) => [wp.id, wp]));
    return this.orderSubject.value.map((id) => byId.get(id)).filter((wp): wp is MapWaypoint => !!wp);
  }

  private currentIds(): string[] {
    return this.currentWaypoints().map((wp) => wp.id);
  }

  /** The waypoint of each point, creating the ones that do not exist. All or nothing. */
  private resolvePoints(points: RoutePoint[]): Observable<string[]> {
    const used = new Set<string>();
    const created: string[] = [];
    // One at a time so the default names and the store stay in order.
    return from(points).pipe(
      concatMap((point) => {
        const existing = this.waypointsCache.find((wp) => wp.id === point.waypointId && samePlace(wp, point));
        if (existing && !used.has(existing.id)) {
          used.add(existing.id);
          return of(existing.id);
        }
        return this.waypointService.createWaypoint(point.lat, point.lon, point.name, true).pipe(tap((id) => created.push(id)));
      }),
      toArray(),
      catchError((err) => {
        created.forEach((id) => this.waypointService.remove(id, false));
        return throwError(() => err);
      }),
    );
  }

  /** Sets a new order and removes the points the app had made only for the previous one. */
  private replaceOrder(ids: string[]): void {
    const dropped = this.currentWaypoints().filter((wp) => wp.generated && !ids.includes(wp.id));
    this.reorderWaypoints(ids);
    dropped.forEach((wp) => this.waypointService.remove(wp.id, false));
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
      return Array.isArray(saved)
        // Offline waypoints used to have a `local-waypoints-` prefix; SignalKResourcesService drops it.
        ? saved.filter((id): id is string => typeof id === 'string').map((id) => id.replace(/^local-waypoints-/, ''))
        : [];
    } catch {
      return [];
    }
  }
}
