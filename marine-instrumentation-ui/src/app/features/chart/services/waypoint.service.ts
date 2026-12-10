import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, combineLatest, distinctUntilChanged, filter, map, shareReplay, switchMap, take, type Observable } from 'rxjs';
import { WaypointStoreService, Waypoint as ResourceWaypoint } from '../../../state/resources/waypoint-store.service';
import { SignalKCourseService } from '../../../data-access/signalk/course/signalk-course.service';
import { GENERATED_WAYPOINT_TYPE, waypointPosition } from '../../../data-access/signalk/resources/resource.models';

export interface MapWaypoint {
  id: string;
  name: string;
  lat: number;
  lon: number;
  createdAt: number;
  /** Made by the app to draw a route (weather routing, loading a saved route), not by the operator. */
  generated?: boolean;
}

const ACTIVE_STORAGE_KEY = 'omi-waypoints-active';

@Injectable({
  providedIn: 'root',
})
export class WaypointService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly storageEnabled = isPlatformBrowser(this.platformId);
  private readonly waypointStore = inject(WaypointStoreService);

  private readonly activeIdSubject = new BehaviorSubject<string | null>(null);
  private waypointsCount = 0;

  readonly waypoints$ = this.waypointStore.waypoints$.pipe(
    map((waypoints) => waypoints
      .map((wp) => this.mapResourceWaypoint(wp))
      .filter((wp): wp is MapWaypoint => !!wp)),
    shareReplay({ bufferSize: 1, refCount: true })
  );
  readonly activeId$ = this.activeIdSubject.asObservable();
  readonly activeWaypoint$ = combineLatest([this.waypoints$, this.activeId$]).pipe(
    map(([waypoints, activeId]) => waypoints.find((wp) => wp.id === activeId) ?? null),
  );

  constructor() {
    if (this.storageEnabled) {
      this.restoreActive();
    }

    this.waypoints$.subscribe((waypoints) => {
      this.waypointsCount = waypoints.length;
      if (waypoints.length === 0) {
        return;
      }
      const activeId = this.activeIdSubject.value;
      if (activeId && !waypoints.some((wp) => wp.id === activeId)) {
        this.activeIdSubject.next(null);
      }
    });

    this.activeId$.subscribe(() => this.persistActive());

    // Bearing and distance on the chart follow the vessel's destination when it changes (leg by leg on a route).
    inject(SignalKCourseService).course$.pipe(
      map((course) => course?.nextPoint?.position ?? null),
      distinctUntilChanged((a, b) => a?.latitude === b?.latitude && a?.longitude === b?.longitude),
      filter((position) => position !== null),
      switchMap((position) => this.waypoints$.pipe(
        map((waypoints) => waypoints.find((wp) =>
          Math.abs(wp.lat - position.latitude) < 1e-6 && Math.abs(wp.lon - position.longitude) < 1e-6)),
        filter((wp) => wp !== undefined),
        take(1),
      )),
    ).subscribe((wp) => this.setActive(wp.id));
  }

  /** Creates a waypoint without making it the active one or part of the route. */
  createWaypoint(lat: number, lon: number, name?: string, generated = false): Observable<string> {
    const index = this.waypointsCount + 1;
    const trimmed = name?.trim();
    const waypointName = trimmed && trimmed.length > 0 ? trimmed : `WP ${index.toString().padStart(2, '0')}`;
    return this.waypointStore.createWaypoint({
      name: waypointName,
      ...(generated ? { type: GENERATED_WAYPOINT_TYPE } : {}),
      position: { latitude: lat, longitude: lon },
    });
  }

  moveWaypoint(id: string, lat: number, lon: number): void {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return;
    }
    this.waypointStore.updateWaypoint(id, { position: { latitude: lat, longitude: lon } });
  }

  setActive(id: string | null): void {
    // Ideally verify ID exists, but we trust the UI for now
    this.activeIdSubject.next(id);
  }

  toggleActive(id: string): void {
    if (this.activeIdSubject.value === id) {
      this.activeIdSubject.next(null);
      return;
    }
    this.setActive(id);
  }

  clearActive(): void {
    this.activeIdSubject.next(null);
  }

  renameWaypoint(id: string, name: string): void {
    const trimmed = name.trim();
    const waypoint = this.waypointStore.getWaypoint(id);
    if (!trimmed || !waypoint || waypoint.name === trimmed) {
      return;
    }
    // A point the operator names is theirs to keep.
    this.waypointStore.updateWaypoint(id, {
      name: trimmed,
      ...(waypoint.type === GENERATED_WAYPOINT_TYPE ? { type: 'waypoint' } : {}),
    });
  }

  deleteWaypoint(id: string): void {
    this.remove(id);
  }

  remove(id: string, offerUndo = true): void {
    if (this.activeIdSubject.value === id) {
      this.activeIdSubject.next(null);
    }
    this.waypointStore.deleteWaypoint(id, offerUndo);
  }

  private persistActive(): void {
    if (!this.storageEnabled) {
      return;
    }
    const activeId = this.activeIdSubject.value;
    if (activeId) {
      localStorage.setItem(ACTIVE_STORAGE_KEY, activeId);
    } else {
      localStorage.removeItem(ACTIVE_STORAGE_KEY);
    }
  }

  private restoreActive(): void {
    const saved = localStorage.getItem(ACTIVE_STORAGE_KEY);
    if (typeof saved === 'string' && saved.length > 0) {
      this.activeIdSubject.next(saved);
    }
  }

  private mapResourceWaypoint(resource: ResourceWaypoint): MapWaypoint | null {
    const position = resource.position ?? waypointPosition(resource);
    if (!position) {
      return null;
    }
    return {
      id: resource.id,
      name: resource.name ?? 'Waypoint',
      lat: position.latitude,
      lon: position.longitude,
      createdAt: resource.timestamp ? new Date(resource.timestamp).getTime() : 0,
      ...(resource.type === GENERATED_WAYPOINT_TYPE ? { generated: true } : {}),
    };
  }
}
