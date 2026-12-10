import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Observable, distinctUntilChanged, filter, map, tap } from 'rxjs';
import { SignalKClientService } from '../../data-access/signalk/signalk-client.service';
import { SignalKResourcesService } from '../../data-access/signalk/resources/signalk-resources.service';
import { SKWaypoint, waypointPosition } from '../../data-access/signalk/resources/resource.models';
import { ResourceErrorService } from './resource-error.service';

export interface Waypoint extends SKWaypoint {
  id: string;
}

@Injectable({
  providedIn: 'root',
})
export class WaypointStoreService {
  private readonly skResources = inject(SignalKResourcesService);
  private readonly errors = inject(ResourceErrorService);

  private readonly _waypoints = new BehaviorSubject<Map<string, Waypoint>>(new Map());

  public readonly waypoints$ = this._waypoints.asObservable().pipe(
    map((m) =>
      Array.from(m.values()).sort((a, b) => {
        // Sort by timestamp descending if available, else name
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
    // Back online: send what was queued and pick up what other displays changed.
    inject(SignalKClientService).connected$
      .pipe(distinctUntilChanged(), filter(Boolean))
      .subscribe(() => this.loadAll());
  }

  public loadAll(): void {
    this._loading.next(true);
    this.skResources.getResources<SKWaypoint>('waypoints').subscribe((resources) => {
      this._waypoints.next(new Map(
        Object.entries(resources).map(([id, waypoint]) => [id, this.withPosition({ ...waypoint, id })]),
      ));
      this._loading.next(false);
    });
  }

  public createWaypoint(wp: Omit<Waypoint, 'id'>): Observable<string> {
    return this.skResources.createResource<SKWaypoint>('waypoints', this.payload(wp)).pipe(
      map(({ id }) => id),
      tap({
        next: (id) => this.put({ ...wp, id, timestamp: new Date().toISOString() }),
        error: (err) => this.errors.report('resources.error.save', err),
      }),
    );
  }

  public updateWaypoint(id: string, wp: Partial<Waypoint>): void {
    const existing = this.getWaypoint(id);
    if (!existing) return;
    const updated = { ...existing, ...wp, id, timestamp: new Date().toISOString() };
    this.put(updated);
    this.skResources.setResource<SKWaypoint>('waypoints', id, this.payload(updated)).subscribe({
      // Again: a list read before the save may have put the old one back.
      next: () => this.put(updated),
      error: (err) => {
        this.put(existing);
        this.errors.report('resources.error.save', err);
      },
    });
  }

  public deleteWaypoint(id: string, offerUndo = true): void {
    const existing = this.getWaypoint(id);
    if (!existing) return;
    this.drop(id);
    this.skResources.deleteResource('waypoints', id).subscribe({
      next: () => {
        this.drop(id);
        if (offerUndo) this.errors.offerUndo(existing.name ?? '', () => this.restore(existing));
      },
      error: (err) => {
        this.put(existing);
        this.errors.report('resources.error.delete', err);
      },
    });
  }

  public getWaypoint(id: string): Waypoint | undefined {
    return this._waypoints.value.get(id);
  }

  private restore(waypoint: Waypoint): void {
    this.skResources.setResource<SKWaypoint>('waypoints', waypoint.id, this.payload(waypoint)).subscribe({
      next: () => this.put(waypoint),
      error: (err) => this.errors.report('resources.error.save', err),
    });
  }

  private drop(id: string): void {
    const next = new Map(this._waypoints.value);
    if (next.delete(id)) this._waypoints.next(next);
  }

  private put(waypoint: Waypoint): void {
    this._waypoints.next(new Map(this._waypoints.value).set(waypoint.id, waypoint));
  }

  /** What Signal K stores. Fields other apps wrote (type, feature properties) are kept. */
  private payload(wp: Partial<Waypoint>): SKWaypoint {
    const { id: _id, timestamp: _timestamp, position, feature, $source: _source, ...rest } =
      wp as Partial<Waypoint> & { $source?: string };
    if (!position) return { ...rest, feature };
    return {
      ...rest,
      feature: {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [position.longitude, position.latitude] },
        properties: feature?.properties ?? {},
      },
    };
  }

  private withPosition(waypoint: Waypoint): Waypoint {
    const position = waypointPosition(waypoint);
    return position ? { ...waypoint, position } : waypoint;
  }
}
