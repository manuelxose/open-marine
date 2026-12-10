import { Injectable, inject, signal } from '@angular/core';
import { EMPTY, Observable, Subscription, catchError, concatMap, finalize, from, take, tap } from 'rxjs';
import { Waypoint, WaypointStoreService } from '../../state/resources/waypoint-store.service';
import { RouteDraft, RouteStoreService } from '../../state/resources/route-store.service';
import { TrackStoreService, Track } from '../../state/resources/track-store.service';
import { ResourceErrorService } from '../../state/resources/resource-error.service';
import { SignalKCourseService } from '../../data-access/signalk/course/signalk-course.service';
import { SignalKResourcesService } from '../../data-access/signalk/resources/signalk-resources.service';
import { GENERATED_WAYPOINT_TYPE } from '../../data-access/signalk/resources/resource.models';
import { SignalKAutopilotService } from '../../data-access/signalk/autopilot/signalk-autopilot.service';
import { AutopilotStoreService, AUTOPILOT_PATHS } from '../../state/autopilot/autopilot-store.service';
import { AutopilotDecisionLogService } from '../autopilot/autopilot-decision-log.service';
import { AppToastService } from '../../shared/components/app-toast/app-toast.service';
import { LanguageService } from '../../core/services/language.service';
import { WaypointFormValue } from './components/waypoint-form/waypoint-form.component';
import { GpxParseResult } from './utils/gpx-parser';

@Injectable({
  providedIn: 'root'
})
export class ResourcesFacadeService {
  private readonly language = inject(LanguageService);
  private readonly waypointStore = inject(WaypointStoreService);
  private readonly routeStore = inject(RouteStoreService);
  private readonly trackStore = inject(TrackStoreService);
  private readonly resources = inject(SignalKResourcesService);
  private readonly courseService = inject(SignalKCourseService);
  private readonly autopilotService = inject(SignalKAutopilotService);
  private readonly autopilotStore = inject(AutopilotStoreService);
  private readonly decisionLog = inject(AutopilotDecisionLogService);
  private readonly errors = inject(ResourceErrorService);
  private readonly toast = inject(AppToastService);

  readonly waypoints$ = this.waypointStore.waypoints$;
  readonly routes$ = this.routeStore.routes$;
  readonly isRecordingTrack$ = this.trackStore.recording$;
  readonly currentTrack$ = this.trackStore.currentTrack$;
  readonly tracks$ = this.trackStore.tracks$;
  readonly course$ = this.courseService.course$;
  /** Waypoint and route changes waiting for Signal K. */
  readonly pendingCount = this.resources.pendingCount;
  /** Those of them Signal K refused. */
  readonly refusedCount = this.resources.refusedCount;

  private navigation = Subscription.EMPTY;
  /** A destination is on its way to Signal K; the pilot engages when it gets there. */
  readonly navigating = signal(false);

  /** Sends queued changes and picks up what other displays saved. */
  refresh() {
      this.resources.forgetRefusals();
      this.waypointStore.loadAll();
      this.routeStore.loadAll();
      this.trackStore.loadAll();
  }

  // Waypoints
  createWaypoint(formValue: WaypointFormValue) {
      this.waypointStore.createWaypoint(this.waypointFrom(formValue)).subscribe({
        error: () => undefined, // reported by the store
      });
  }

  updateWaypoint(id: string, formValue: WaypointFormValue) {
      this.waypointStore.updateWaypoint(id, this.waypointFrom(formValue, this.waypointStore.getWaypoint(id)));
  }

  deleteWaypoint(id: string) {
      this.waypointStore.deleteWaypoint(id);
  }

  private waypointFrom(form: WaypointFormValue, existing?: Waypoint): Omit<Waypoint, 'id'> {
      return {
          name: form.name.trim(),
          description: form.description,
          position: { latitude: form.lat, longitude: form.lon },
          feature: { properties: { ...existing?.feature?.properties, icon: form.icon } },
          // Edited by hand: no longer a point the app may remove with its route.
          ...(existing?.type === GENERATED_WAYPOINT_TYPE ? { type: 'waypoint' } : {}),
      };
  }

  // Routes
  createRoute(draft: RouteDraft) {
      this.routeStore.createRoute(draft).subscribe({ error: () => undefined });
  }

  updateRoute(id: string, draft: RouteDraft) {
      this.routeStore.updateRoute(id, draft).subscribe({ error: () => undefined });
  }

  deleteRoute(id: string) {
      this.routeStore.deleteRoute(id);
  }

  // Navigation (Signal K Course API)
  navigateToWaypoint(id: string) {
      this.navigate(this.courseService.setDestination(id), 'resources.error.destination');
  }

  navigateToRoute(id: string) {
      this.navigate(this.courseService.activateRoute(id), 'resources.error.activate_route');
  }

  /** The last order wins: Stop or another destination cancels one that has not engaged the pilot yet. */
  private navigate(course: Observable<void>, errorKey: string) {
      this.navigation.unsubscribe();
      const pilotState = this.pilotState();
      this.navigating.set(true);
      this.navigation = course.pipe(
          concatMap(() => this.engageRoute(pilotState)),
          finalize(() => this.navigating.set(false)),
      ).subscribe({
          error: (err) => this.destinationFailed(errorKey, err),
      });
  }

  skipRoutePoint(step: 1 | -1) {
      this.courseService.skipPoint(step).subscribe({
          error: (err) => this.errors.report('resources.error.destination', err),
      });
  }

  clearNavigation() {
      this.navigation.unsubscribe();
      this.courseService.clearCourse().subscribe({
          next: () => {
              // Without a course the engine holds the last heading; it does not disengage.
              if (this.pilotState() === 'route') {
                  this.toast.show({ message: this.language.translate('resources.course.pilot_holds'), type: 'warning' });
              }
          },
          error: (err) => this.errors.report('resources.error.clear', err),
      });
  }

  private destinationFailed(messageKey: string, err: unknown) {
      this.decisionLog.record('warn', 'DESTINATION_FAILED', this.errorText(err));
      this.errors.report(messageKey, err);
  }

  /**
   * The operator clicked Navigate/Follow on a resource, so this is an explicit
   * request to engage ROUTE after the destination has been set. Not if the pilot's
   * state has changed since the click: whoever changed it decided later.
   */
  private engageRoute(stateAtClick: string): Observable<void> {
      const state = this.pilotState();
      if (state === 'fault') {
          this.toast.show({ message: 'The pilot has a fault: clear it before navigating', type: 'warning' });
          return EMPTY;
      }
      if (state !== stateAtClick || !['auto', 'wind', 'route', 'standby'].includes(state)) {
          this.toast.show({ message: 'Destination set. Check the autopilot.', type: 'info' });
          return EMPTY;
      }
      return this.autopilotService.engage('route').pipe(
          tap(() => this.toast.show({ message: 'Pilot in route mode: steering to the destination', type: 'success' })),
          catchError(() => {
              this.toast.show({ message: 'Could not switch the pilot to route mode', type: 'error' });
              return EMPTY;
          }),
      );
  }

  private pilotState(): string {
      return this.autopilotStore.getSnapshot<string>(AUTOPILOT_PATHS.state) ?? 'standby';
  }

  private errorText(err: unknown): string {
      const e = err as { error?: { error?: string; message?: string }; message?: string; status?: number };
      return e?.error?.error ?? e?.error?.message ?? e?.message ?? (typeof e?.status === 'number' ? `HTTP ${e.status}` : 'error');
  }

  // Tracks
  startTrackRecording() {
      this.trackStore.startRecording();
  }

  stopTrackRecording() {
      this.trackStore.stopRecording();
  }

  saveTrack(name: string) {
      this.trackStore.saveTrack(name);
  }

  discardTrack() {
      this.trackStore.discardTrack();
  }

  deleteTrack(id: Track['id']) {
      this.trackStore.deleteTrack(id);
  }

  // Import
  /** One at a time; stops at the first item Signal K refuses. Waypoints already here are skipped. */
  importGpx(data: GpxParseResult) {
      this.waypoints$.pipe(take(1)).subscribe((existing) => {
          const key = (name: string | undefined, lat: number, lon: number) => `${name}|${lat.toFixed(5)}|${lon.toFixed(5)}`;
          const known = new Set(existing.flatMap((wp) =>
              wp.position ? [key(wp.name, wp.position.latitude, wp.position.longitude)] : []));
          const jobs: Array<Observable<unknown>> = [];

          for (const wp of data.waypoints) {
              const name = wp.name || this.language.translate('Imported Waypoint');
              const id = key(name, wp.lat, wp.lon);
              if (known.has(id)) continue;
              known.add(id);
              jobs.push(this.waypointStore.createWaypoint({
                  name,
                  ...(wp.desc ? { description: wp.desc } : {}),
                  position: { latitude: wp.lat, longitude: wp.lon },
              }));
          }
          for (const route of data.routes) {
              if (route.points.length < 2) continue;
              jobs.push(this.routeStore.createRoute({
                  name: route.name || this.language.translate('Imported Route'),
                  ...(route.desc ? { description: route.desc } : {}),
                  points: route.points,
              }));
          }
          for (const track of data.tracks) {
              if (track.points.length < 2) continue;
              jobs.push(this.trackStore.addTrack({
                  name: track.name || this.language.translate('Imported Track'),
                  feature: {
                      type: 'Feature',
                      geometry: { type: 'LineString', coordinates: track.points.map((p) => [p.lon, p.lat]) },
                      properties: {},
                  },
              }));
          }

          let done = 0;
          const total = data.waypoints.length + data.routes.length + data.tracks.length;
          const report = (type: 'success' | 'warning') => this.toast.show({
              message: `${this.language.translate('resources.imported')}: ${done}/${total}`,
              type,
              duration: 8000,
          });
          from(jobs).pipe(concatMap((job) => job)).subscribe({
              next: () => (done += 1),
              complete: () => report('success'),
              error: () => report('warning'), // the cause was reported by the store
          });
      });
  }
}
