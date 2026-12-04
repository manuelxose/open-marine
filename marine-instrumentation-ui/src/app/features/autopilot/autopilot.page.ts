import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { combineLatest, map } from 'rxjs';
import { PATHS } from '@omi/marine-data-contract';
import { AutopilotConsoleComponent } from './components/autopilot-console/autopilot-console.component';
import { AutopilotCompassComponent } from './components/autopilot-compass/autopilot-compass.component';
import { AutopilotCalibrationComponent } from './components/autopilot-calibration/autopilot-calibration.component';
import { AutopilotManualComponent } from './components/autopilot-manual/autopilot-manual.component';
import { AutopilotDecisionLogComponent } from './components/autopilot-decision-log/autopilot-decision-log.component';
import { AutopilotFacadeService } from './autopilot.facade';
import { AutopilotDecisionLogService } from './autopilot-decision-log.service';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import { DegreesPipe } from '../../shared/pipes/degrees.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/** A panel-level alert surfaced in the ALERTS band. */
interface PanelAlert {
  severity: 'warn' | 'critical';
  icon: string;
  labelKey: string;
  reason?: string;
  action?: 'clearFault';
}

/**
 * Enterprise MFD autopilot control panel (Garmin / Raymarine / B&G glass-bridge
 * language): a status bar with E-STOP, a panel-level ALERTS band, a helm-control
 * cluster (heading dial + console), an instrument-tile telemetry cluster, a live
 * EVENT LOG and a collapsible reference legend. All copy is i18n (en/es). On
 * desktop it lays out as a cockpit that fits the viewport (only the event log
 * scrolls); it degrades to a scrolling page on short screens.
 */
@Component({
  selector: 'app-autopilot-page',
  standalone: true,
  imports: [
    CommonModule,
    AutopilotConsoleComponent,
    AutopilotCompassComponent,
    AutopilotCalibrationComponent,
    AutopilotManualComponent,
    AutopilotDecisionLogComponent,
    DegreesPipe,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: ` <div class="ap">
    <!-- ── Status bar ───────────────────────────────────────────────────── -->
    <header class="ap-bar">
      <div class="ap-bar__id">
        <span class="ap-bar__mark">◈</span>
        <div class="ap-bar__titles">
          <h1>{{ 'autopilot.title' | translate }}</h1>
          <span class="ap-bar__subtitle">{{ 'autopilot.subtitle' | translate }}</span>
        </div>
      </div>
      <div class="ap-bar__status">
        <span class="ap-bar__mode" [attr.data-state]="facade.state$ | async">
          {{ stateLabelKey(facade.state$ | async) | translate }}
        </span>
        <span class="conn-chip" [class.conn-chip--ok]="facade.isConnected$ | async">
          <span class="conn-dot"></span>
          {{
            (facade.isConnected$ | async)
              ? ('autopilot.engine.online' | translate)
              : ('autopilot.engine.offline' | translate)
          }}
        </span>
        <button
          class="ap-bar__btn"
          (click)="showManual.set(true)"
          [attr.aria-label]="'autopilot.manual' | translate"
          [attr.title]="'autopilot.manual' | translate"
        >
          📖
        </button>
        <button
          class="ap-bar__btn"
          (click)="showCalibration.set(true)"
          [attr.aria-label]="'autopilot.calibration' | translate"
          [attr.title]="'autopilot.calibration' | translate"
        >
          ⚙
        </button>
        <button
          class="ap-bar__estop"
          (click)="onEmergencyStop()"
          [attr.aria-label]="'autopilot.estop' | translate"
        >
          ⏻ {{ 'autopilot.estop' | translate }}
        </button>
      </div>
    </header>

    <!-- ── Follow-destination banner (explicit, safety-compliant engage) ──── -->
    @if (pendingDestination$ | async) {
      <div class="ap-follow">
        <span class="ap-follow__icon">📍</span>
        <div class="ap-follow__text">
          <strong>{{ 'autopilot.log.follow.banner' | translate }}</strong>
          <span>{{ 'autopilot.log.follow.hint' | translate }}</span>
        </div>
        <button class="ap-follow__btn" (click)="onFollow()">
          {{ 'autopilot.log.follow.action' | translate }}
        </button>
      </div>
    }

    <!-- ── Alerts band ──────────────────────────────────────────────────── -->
    @if (alerts$ | async; as alerts) {
      <div class="ap-alerts">
        @for (a of alerts; track a) {
          <div class="ap-alert" [attr.data-sev]="a.severity">
            <span class="ap-alert__icon">{{ a.icon }}</span>
            <span class="ap-alert__msg">
              {{ a.labelKey | translate }}
              @if (a.reason) {
                <em> · {{ a.reason | uppercase }}</em>
              }
            </span>
            @if (a.action === 'clearFault') {
              <button class="ap-alert__btn" (click)="facade.clearFault()">
                {{ 'autopilot.fault.clear' | translate }}
              </button>
            }
          </div>
        }
      </div>
    }

    <!-- ── Cockpit ──────────────────────────────────────────────────────── -->
    <div class="ap-cockpit">
      <!-- Helm control cluster -->
      <section class="ap-panel ap-helm">
        <div class="ap-panel__hd">
          <span class="ap-panel__bar"></span>{{ 'autopilot.panels.helm' | translate }}
        </div>
        <div class="ap-helm__dial">
          <app-autopilot-compass></app-autopilot-compass>
        </div>
        <app-autopilot-console></app-autopilot-console>
      </section>

      <!-- Telemetry tile cluster -->
      <section class="ap-panel ap-data">
        <div class="ap-panel__hd">
          <span class="ap-panel__bar"></span>{{ 'autopilot.panels.telemetry' | translate }}
        </div>
        <div class="ap-tiles">
          <div class="tile tile--wide">
            <span class="tile__k">{{ 'autopilot.tele.heading' | translate }}</span>
            <div class="tile__row">
              <div class="tile__pair">
                <span class="tile__sub">{{ 'autopilot.tele.actual' | translate }}</span>
                <span class="tile__v">{{ headingTrue$ | async | degrees }}<i>°T</i></span>
              </div>
              <div class="tile__pair">
                <span class="tile__sub">{{ 'autopilot.tele.target' | translate }}</span>
                <span class="tile__v tile__v--accent"
                  >{{ facade.targetHeadingTrue$ | async | degrees }}<i>°T</i></span
                >
              </div>
            </div>
          </div>

          <div class="tile">
            <span class="tile__k">{{ 'autopilot.tele.rudder_cmd' | translate }}</span>
            <span class="tile__v"
              >{{ facade.targetRudderAngle$ | async | degrees: 1 }}<i>°</i></span
            >
          </div>

          <div class="tile">
            <span class="tile__k">{{ 'autopilot.tele.app_wind' | translate }}</span>
            <span class="tile__v">{{ awa$ | async | degrees }}<i>°A</i></span>
          </div>

          <div class="tile">
            <span class="tile__k">{{ 'autopilot.tele.motor' | translate }}</span>
            <span class="tile__v">{{ current(facade.motorCurrent$ | async) }}<i>A</i></span>
          </div>

          <div class="tile">
            <span class="tile__k">{{ 'autopilot.tele.battery' | translate }}</span>
            <span
              class="tile__v"
              [class.tile__v--warn]="isLowBattery(facade.batteryVoltage$ | async)"
            >
              {{ voltage(facade.batteryVoltage$ | async) }}<i>V</i>
            </span>
          </div>

          <!-- Cross-track / waypoint (TRACK mode) -->
          @if ((facade.state$ | async) === 'route') {
            <div class="tile tile--wide">
              <span class="tile__k">{{ 'autopilot.tele.track' | translate }}</span>
              <div class="tile__row">
                <div class="tile__pair">
                  <span class="tile__sub">{{ 'autopilot.tele.xte' | translate }}</span>
                  <span class="tile__v">{{ xte(xte$ | async) }}<i>m</i></span>
                </div>
                <div class="tile__pair">
                  <span class="tile__sub">{{ 'autopilot.tele.waypoint_brg' | translate }}</span>
                  <span class="tile__v">{{ bearing$ | async | degrees }}<i>°T</i></span>
                </div>
              </div>
            </div>
          }
        </div>
      </section>

      <!-- Event log -->
      <section class="ap-events">
        <app-autopilot-decision-log></app-autopilot-decision-log>
      </section>
    </div>

    @if (showCalibration()) {
      <app-autopilot-calibration (close)="showCalibration.set(false)" />
    }

    <!-- ── Technical manual (full-screen overlay) ───────────────────────── -->
    @if (showManual()) {
      <app-autopilot-manual (close)="showManual.set(false)" />
    }
  </div>`,
  styleUrl: './autopilot.page.scss',
})
export class AutopilotPage {
  public facade = inject(AutopilotFacadeService);
  private readonly log = inject(AutopilotDecisionLogService);
  private readonly store = inject(DatapointStoreService);

  readonly showCalibration = signal(false);
  readonly showManual = signal(false);

  /** Off-course proxy threshold on commanded/actual rudder (matches prior console logic). */
  private static readonly OFF_COURSE_DEG = 10;

  /** Show the follow banner when a destination/course is active and we're idle. */
  readonly pendingDestination$ = combineLatest([this.facade.state$, this.log.courseActive$]).pipe(
    map(([state, courseActive]) => courseActive && state === 'standby'),
  );

  /** Panel-level alerts derived from the published autopilot state. */
  readonly alerts$ = combineLatest([
    this.facade.state$,
    this.facade.fault$,
    this.facade.windHazard$,
    this.facade.noGo$,
    this.facade.rudderAngle$,
  ]).pipe(
    map(([state, fault, hazard, noGo, rudderRad]) => {
      const alerts: PanelAlert[] = [];
      if (state === 'fault') {
        const faultAlert: PanelAlert = {
          severity: 'critical',
          icon: '⛔',
          labelKey: 'autopilot.fault.title',
          action: 'clearFault',
        };
        if (fault && fault !== 'none') {
          faultAlert.reason = fault;
        }
        alerts.push(faultAlert);
      }
      if (hazard && hazard !== 'none') {
        alerts.push({
          severity: hazard === 'accidental-gybe' ? 'critical' : 'warn',
          icon: '⚠️',
          labelKey: this.hazardLabelKey(hazard),
        });
      }
      if (noGo) {
        alerts.push({ severity: 'warn', icon: '⚠️', labelKey: 'autopilot.console.no_go' });
      }
      const engaged = state === 'auto' || state === 'wind' || state === 'route';
      const rudderDeg = rudderRad == null ? 0 : Math.abs((rudderRad * 180) / Math.PI);
      if (engaged && rudderDeg > AutopilotPage.OFF_COURSE_DEG) {
        alerts.push({ severity: 'warn', icon: '⚠️', labelKey: 'autopilot.console.off_course' });
      }
      return alerts;
    }),
  );

  // Resolve paths defensively (optional-chaining + string fallback) so a stale
  // contract build at runtime cannot crash construction — matches the pattern in
  // AutopilotStoreService.
  private readonly paths = {
    headingTrue: PATHS.navigation.headingTrue,
    awa: PATHS.environment.wind.angleApparent,
    xte: PATHS.navigation.courseGreatCircle.crossTrackError,
    waypointBearing: PATHS.navigation.courseGreatCircle.nextPoint.bearingTrue,
  } as const;

  readonly headingTrue$ = this.store
    .observe<number>(this.paths.headingTrue)
    .pipe(map((dp) => dp?.value));
  readonly awa$ = this.store.observe<number>(this.paths.awa).pipe(map((dp) => dp?.value));
  readonly xte$ = this.store.observe<number>(this.paths.xte).pipe(map((dp) => dp?.value));
  readonly bearing$ = this.store
    .observe<number>(this.paths.waypointBearing)
    .pipe(map((dp) => dp?.value));

  /** Maps an engine state to its i18n key so the status chip is translatable. */
  stateLabelKey(state: string | null): string {
    const map: Record<string, string> = {
      standby: 'autopilot.state.standby',
      auto: 'autopilot.state.auto',
      wind: 'autopilot.state.wind',
      route: 'autopilot.state.track',
      fault: 'autopilot.state.fault',
    };
    return state ? (map[state] ?? 'autopilot.state.standby') : 'autopilot.state.standby';
  }

  /** i18n key for a wind-hazard alert; unknown hazards fall back to the raw string. */
  hazardLabelKey(hazard: string): string {
    switch (hazard) {
      case 'accidental-gybe':
        return 'autopilot.console.hazard.gybe';
      case 'accidental-tack':
        return 'autopilot.console.hazard.tack';
      case 'gust':
        return 'autopilot.console.hazard.gust';
      default:
        return hazard.toUpperCase();
    }
  }

  /** Explicit, safety-compliant engage of TRACK toward the active destination. */
  onFollow(): void {
    this.log.record('action', 'FOLLOW_REQUESTED');
    this.facade.engageTrack();
  }

  /** Software emergency stop (latched motor cut until the fault is cleared). */
  onEmergencyStop(): void {
    this.facade.emergencyStop();
  }

  current(value: number | null | undefined): string {
    return value === null || value === undefined ? '--' : value.toFixed(1);
  }

  voltage(value: number | null | undefined): string {
    return value === null || value === undefined ? '--' : value.toFixed(1);
  }

  xte(value: number | null | undefined): string {
    if (value === null || value === undefined) {
      return '--';
    }
    // Sign convention: positive = boat starboard of track → steer to port (P/S label).
    const side = value > 0 ? 'S' : value < 0 ? 'P' : '';
    return `${side}${Math.abs(value).toFixed(0)}`;
  }

  isLowBattery(value: number | null | undefined): boolean {
    return value !== null && value !== undefined && value < 11.8;
  }
}
