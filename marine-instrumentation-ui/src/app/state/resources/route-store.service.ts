import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, EMPTY, Observable, distinctUntilChanged, filter, map, tap } from 'rxjs';
import { SignalKClientService } from '../../data-access/signalk/signalk-client.service';
import { SignalKResourcesService } from '../../data-access/signalk/resources/signalk-resources.service';
import { RoutePoint, SKRoute, routeFeature, routePoints } from '../../data-access/signalk/resources/resource.models';
import { METERS_PER_NM, bearingDistanceNm } from '../../core/calculations/navigation';
import { ResourceErrorService } from './resource-error.service';

export interface Route extends SKRoute {
  id: string;
  points: RoutePoint[];
  totalDistanceNm: number;
}

export interface RouteDraft {
  name: string;
  description?: string;
  points: RoutePoint[];
}

export const routeDistanceNm = (points: ReadonlyArray<{ lat: number; lon: number }>): number =>
  points.slice(1).reduce((sum, to, index) => sum + bearingDistanceNm(points[index]!, to).distanceNm, 0);

@Injectable({
  providedIn: 'root',
})
export class RouteStoreService {
  private readonly skResources = inject(SignalKResourcesService);
  private readonly errors = inject(ResourceErrorService);

  private readonly _routes = new BehaviorSubject<Map<string, Route>>(new Map());

  public readonly routes$ = this._routes.asObservable().pipe(
    map((m) =>
      Array.from(m.values()).sort((a, b) => {
        const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
        const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
        return tb - ta;
      }),
    ),
  );

  private readonly _loading = new BehaviorSubject<boolean>(false);
  public readonly loading$ = this._loading.asObservable();

  constructor() {
    this.loadAll();
    inject(SignalKClientService).connected$
      .pipe(distinctUntilChanged(), filter(Boolean))
      .subscribe(() => this.loadAll());
  }

  public loadAll(): void {
    this._loading.next(true);
    this.skResources.getResources<SKRoute>('routes').subscribe((resources) => {
      this._routes.next(new Map(Object.entries(resources).map(([id, route]) => [id, this.toRoute(id, route)])));
      this._loading.next(false);
    });
  }

  /** Emits the new id once saved; reports and errors when Signal K refuses it. */
  public createRoute(draft: RouteDraft): Observable<string> {
    const payload = this.payload(draft);
    return this.skResources.createResource<SKRoute>('routes', payload).pipe(
      map(({ id }) => id),
      tap({
        next: (id) => this.put(this.toRoute(id, { ...payload, timestamp: new Date().toISOString() })),
        error: (err) => this.errors.report('resources.error.save', err),
      }),
    );
  }

  public updateRoute(id: string, draft: RouteDraft): Observable<void> {
    const existing = this.getRoute(id);
    if (!existing) return EMPTY;
    const payload = this.payload(draft, existing);
    return this.skResources.setResource<SKRoute>('routes', id, payload).pipe(
      tap({
        next: () => this.put(this.toRoute(id, { ...payload, timestamp: new Date().toISOString() })),
        error: (err) => this.errors.report('resources.error.save', err),
      }),
    );
  }

  public deleteRoute(id: string): void {
    const existing = this.getRoute(id);
    if (!existing) return;
    this.drop(id);
    this.skResources.deleteResource('routes', id).subscribe({
      next: () => {
        // Again: a list read before the deletion may have put it back.
        this.drop(id);
        this.errors.offerUndo(existing.name ?? '', () => this.restore(existing));
      },
      error: (err) => {
        this.put(existing);
        this.errors.report('resources.error.delete', err);
      },
    });
  }

  public getRoute(id: string): Route | undefined {
    return this._routes.value.get(id);
  }

  private restore(route: Route): void {
    this.skResources.setResource<SKRoute>('routes', route.id, this.stored(route)).subscribe({
      next: () => this.put(route),
      error: (err) => this.errors.report('resources.error.save', err),
    });
  }

  private drop(id: string): void {
    const next = new Map(this._routes.value);
    if (next.delete(id)) this._routes.next(next);
  }

  private put(route: Route): void {
    this._routes.next(new Map(this._routes.value).set(route.id, route));
  }

  private toRoute(id: string, route: SKRoute): Route {
    const points = routePoints(route);
    return { ...route, id, points, totalDistanceNm: routeDistanceNm(points) };
  }

  private payload(draft: RouteDraft, existing?: Route): SKRoute {
    return {
      ...(existing ? this.stored(existing) : {}),
      name: draft.name,
      ...(draft.description !== undefined ? { description: draft.description } : {}),
      distance: Math.round(routeDistanceNm(draft.points) * METERS_PER_NM),
      feature: routeFeature(draft.points),
    };
  }

  /** The route as Signal K stores it, without what this app or the server adds. */
  private stored(route: Route): SKRoute {
    const { id: _id, points: _points, totalDistanceNm: _total, timestamp: _timestamp, $source: _source, ...rest } =
      route as Route & { $source?: string };
    return rest;
  }
}
