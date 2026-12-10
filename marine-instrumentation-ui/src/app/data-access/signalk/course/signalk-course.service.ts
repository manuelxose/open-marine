import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {
  EMPTY,
  Observable,
  Subject,
  catchError,
  concatMap,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  merge,
  shareReplay,
  startWith,
  switchMap,
  tap,
  throwError,
  timeout,
} from 'rxjs';
import { PATHS } from '@omi/marine-data-contract';
import { APP_ENVIRONMENT, AppEnvironment } from '../../../core/config/app-environment.token';
import { EnvironmentStateService } from '../../../core/services/environment-state.service';
import { DatapointStoreService } from '../../../state/datapoints/datapoint-store.service';
import { SignalKClientService } from '../signalk-client.service';
import { SignalKResourcesService, UnsentChangesError } from '../resources/signalk-resources.service';
import type { ResourceType, SKPosition } from '../resources/resource.models';

const REQUEST_TIMEOUT_MS = 8_000;

/** GET …/navigation/course */
export interface ActiveCourse {
  activeRoute: { href: string; name?: string; reverse?: boolean; pointIndex: number; pointTotal: number } | null;
  nextPoint: { href?: string; type?: string; position: SKPosition | null } | null;
}

/**
 * The vessel's destination, held by the Signal K v2 Course API. There is no local stand-in: the
 * autopilot steers by what the server has, so a destination it did not take must be an error.
 */
@Injectable({
  providedIn: 'root',
})
export class SignalKCourseService {
  private readonly http = inject(HttpClient);
  private readonly bootEnv = inject<AppEnvironment>(APP_ENVIRONMENT);
  private readonly envState = inject(EnvironmentStateService);
  private readonly resources = inject(SignalKResourcesService);
  private readonly refresh$ = new Subject<void>();

  /** Read again after our own commands and when the destination moves (arrival, another display). */
  readonly course$: Observable<ActiveCourse | null> = merge(
    this.refresh$,
    inject(SignalKClientService).connected$.pipe(distinctUntilChanged(), filter(Boolean)),
    inject(DatapointStoreService).observe<SKPosition | null>(PATHS.navigation.courseGreatCircle.nextPoint.position).pipe(
      map((point) => JSON.stringify(point?.value ?? null)),
      distinctUntilChanged(),
    ),
  ).pipe(
    debounceTime(100),
    switchMap(() => this.http.get<ActiveCourse>(this.url()).pipe(
      timeout(REQUEST_TIMEOUT_MS),
      // Keep the last known course: losing the link does not cancel it on the server.
      catchError(() => EMPTY),
    )),
    map((course) => (course?.nextPoint?.position ? course : null)),
    startWith(null),
    shareReplay({ bufferSize: 1, refCount: false }),
  );

  setDestination(waypointId: string): Observable<void> {
    return this.follow('waypoints', waypointId, '/destination');
  }

  activateRoute(routeId: string): Observable<void> {
    return this.follow('routes', routeId, '/activeRoute');
  }

  /** The server resolves the href with its own copy, so it must have this device's changes first. */
  private follow(type: ResourceType, id: string, path: string): Observable<void> {
    return this.resources.flush(type).pipe(
      concatMap(() => this.resources.isPending(type, id)
        ? throwError(() => new UnsentChangesError(`${type}/${id} has changes Signal K does not have`))
        : this.command('PUT', path, { href: `/resources/${type}/${id}` })),
    );
  }

  /** Moves the active route's destination forward (1) or back (-1) one point. */
  skipPoint(step: 1 | -1): Observable<void> {
    return this.command('PUT', '/activeRoute/nextPoint', { value: step });
  }

  clearCourse(): Observable<void> {
    return this.command('DELETE', '');
  }

  private command(method: 'PUT' | 'DELETE', path: string, body?: unknown): Observable<void> {
    return this.http.request(method, `${this.url()}${path}`, { body }).pipe(
      timeout(REQUEST_TIMEOUT_MS),
      tap(() => this.refresh$.next()),
      map(() => undefined),
    );
  }

  private url(): string {
    const base = (this.envState.snapshot ?? this.bootEnv).signalKBaseUrl.replace(/\/(v\d+(\/api)?\/?)?$/, '');
    return `${base}/v2/api/vessels/self/navigation/course`;
  }
}
