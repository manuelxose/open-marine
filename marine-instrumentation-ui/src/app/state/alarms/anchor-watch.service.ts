import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Alarm, AlarmSeverity, AlarmState } from '../../core/models/alarm.models';
import { AlarmStoreService } from './alarm-store.service';

export interface AnchorWatchConfig {
  /** Anchor position as [lon, lat] */
  anchorPosition: [number, number];
  /** Safety radius in meters */
  radiusMeters: number;
  /** Timestamp when anchor watch was activated */
  activatedAt: number;
}

export interface AnchorWatchState {
  active: boolean;
  config: AnchorWatchConfig | null;
  currentDistanceMeters: number | null;
  isOutsideRadius: boolean;
  alarmActive: boolean;
}

export interface LatLon {
  lat: number;
  lon: number;
}

export const ANCHOR_WATCH_ALARM_ID = 'anchor-watch';
export const DEFAULT_ANCHOR_RADIUS_M = 40;

const INACTIVE: AnchorWatchState = {
  active: false,
  config: null,
  currentDistanceMeters: null,
  isOutsideRadius: false,
  alarmActive: false,
};

/**
 * The chart used to keep its own anchor here as { anchorPosition: [lon, lat], radiusMeters }.
 * AlarmsFacadeService persists the alarm-store anchor under the same key with { lat, lon }.
 */
const ANCHOR_STORAGE_KEY = 'omi-anchor-watch';

/**
 * The one anchor watch. It lives in the alarm store as the `anchor-watch` alarm, so it shows in the
 * alarm banner, persists, and keeps being checked off the chart page: AlarmsFacadeService compares
 * the vessel position with it every second and raises it to Critical on drag. This service is the
 * shared way to set and clear it (chart and Alarms page) and the chart's view of it.
 */
@Injectable({ providedIn: 'root' })
export class AnchorWatchService {
  private readonly alarmStore = inject(AlarmStoreService);
  private readonly _state$ = new BehaviorSubject<AnchorWatchState>(INACTIVE);

  readonly state$: Observable<AnchorWatchState> = this._state$.asObservable();
  readonly isActive$: Observable<boolean> = this._state$.pipe(map((s) => s.active));
  readonly isAlarming$: Observable<boolean> = this._state$.pipe(map((s) => s.alarmActive));

  constructor() {
    this.alarmStore.alarms$
      .pipe(map((alarms) => toState(alarms.find((a) => a.id === ANCHOR_WATCH_ALARM_ID))))
      .subscribe((state) => this._state$.next(state));
    this.migrateLegacyChartAnchor();
  }

  get snapshot(): AnchorWatchState {
    return this._state$.value;
  }

  /** Set (or update) the anchor; severity follows the distance the caller already knows. */
  activate(
    anchor: LatLon,
    radiusMeters = DEFAULT_ANCHOR_RADIUS_M,
    currentDistanceMeters = 0,
    setAt = Date.now(),
  ): void {
    const dragging = currentDistanceMeters > radiusMeters;
    this.alarmStore.triggerAlarm(
      ANCHOR_WATCH_ALARM_ID,
      'anchor-watch',
      dragging ? AlarmSeverity.Critical : AlarmSeverity.Warning,
      dragging ? 'ANCHOR DRAG DETECTED' : 'Anchor Watch Active',
      { anchorPosition: anchor, radius: radiusMeters, currentDistance: currentDistanceMeters, setAt },
    );
  }

  deactivate(): void {
    this.alarmStore.clearAlarm(ANCHOR_WATCH_ALARM_ID);
  }

  /** Chart button: drop the anchor at the vessel ([lon, lat]) or raise it. */
  toggle(vesselPosition: [number, number] | null, radiusMeters = DEFAULT_ANCHOR_RADIUS_M): void {
    if (this.snapshot.active) {
      this.deactivate();
    } else if (vesselPosition) {
      this.activate({ lon: vesselPosition[0], lat: vesselPosition[1] }, radiusMeters);
    }
  }

  // An active anchor must not vanish on upgrade: move it into the alarm store once.
  private migrateLegacyChartAnchor(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(ANCHOR_STORAGE_KEY);
      const legacy = raw ? (JSON.parse(raw) as Partial<AnchorWatchConfig>) : null;
      if (!legacy || !Array.isArray(legacy.anchorPosition)) return; // absent, or already the alarm-store shape
      localStorage.removeItem(ANCHOR_STORAGE_KEY);
      const [lon, lat] = legacy.anchorPosition;
      if (!this.snapshot.active && Number.isFinite(lon) && Number.isFinite(lat)) {
        this.activate({ lon, lat }, legacy.radiusMeters || DEFAULT_ANCHOR_RADIUS_M, 0, legacy.activatedAt);
      }
    } catch {
      // unreadable legacy entry: nothing to migrate
    }
  }
}

function toState(alarm: Alarm | undefined): AnchorWatchState {
  const anchor = alarm?.data?.['anchorPosition'] as LatLon | undefined;
  if (!alarm || !anchor || alarm.state === AlarmState.Cleared || alarm.state === AlarmState.Inactive) {
    return INACTIVE;
  }
  const radius = Number(alarm.data?.['radius']) || DEFAULT_ANCHOR_RADIUS_M;
  const distance = alarm.data?.['currentDistance'];
  const dragging = alarm.severity === AlarmSeverity.Critical;
  return {
    active: true,
    config: {
      anchorPosition: [anchor.lon, anchor.lat],
      radiusMeters: radius,
      activatedAt: Number(alarm.data?.['setAt']) || alarm.timestamp,
    },
    currentDistanceMeters: typeof distance === 'number' ? distance : null,
    isOutsideRadius: dragging,
    alarmActive: dragging,
  };
}
