import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { combineLatest, map } from 'rxjs';
import { AutopilotConsoleComponent } from './components/autopilot-console/autopilot-console.component';
import { AutopilotCompassComponent } from './components/autopilot-compass/autopilot-compass.component';
import { AutopilotCalibrationComponent } from './components/autopilot-calibration/autopilot-calibration.component';
import { AutopilotManualComponent } from './components/autopilot-manual/autopilot-manual.component';
import { AutopilotDecisionLogComponent } from './components/autopilot-decision-log/autopilot-decision-log.component';
import { AutopilotFacadeService } from './autopilot.facade';
import { AutopilotDecisionLogService } from './autopilot-decision-log.service';
import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import { InstrumentTileComponent } from '../instruments/components/instrument-tile/instrument-tile.component';
import { getInstrumentById } from '../instruments/data/instrument-catalog';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/** A panel-level alert surfaced in the ALERTS band. */
interface PanelAlert {
  severity: 'warn' | 'critical';
  labelKey: string;
  reason?: string;
  action?: 'clearFault';
}

/**
 * Autopilot page: heading dial and steering readings beside the control keys, with the decision log below.
 * The emergency stop stays in the page bar, always in view.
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
    AppIconComponent,
    InstrumentTileComponent,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './autopilot.page.html',
  styleUrl: './autopilot.page.scss',
})
export class AutopilotPage {
  public facade = inject(AutopilotFacadeService);
  private readonly log = inject(AutopilotDecisionLogService);

  readonly showCalibration = signal(false);
  readonly showManual = signal(false);

  /** Steering readings under the dial; the last three only matter while following a track. */
  readonly tiles = [
    { instrument: getInstrumentById('rudder')!, labelKey: 'autopilot.console.rudder', track: false },
    { instrument: getInstrumentById('rudder_cmd')!, labelKey: 'autopilot.tele.rudder_cmd', track: false },
    { instrument: getInstrumentById('drive_current')!, labelKey: 'autopilot.tele.motor', track: false },
    { instrument: getInstrumentById('awa')!, labelKey: 'autopilot.tele.app_wind', track: false },
    { instrument: getInstrumentById('sog')!, labelKey: 'autopilot.tele.speed', track: false },
    { instrument: getInstrumentById('battery_v')!, labelKey: 'autopilot.tele.battery', track: false },
    { instrument: getInstrumentById('xte')!, labelKey: 'autopilot.tele.xte', track: true },
    { instrument: getInstrumentById('dtw')!, labelKey: 'autopilot.tele.waypoint_dist', track: true },
    { instrument: getInstrumentById('btw')!, labelKey: 'autopilot.tele.waypoint_brg', track: true },
  ];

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
         
          labelKey: this.hazardLabelKey(hazard),
        });
      }
      if (noGo) {
        alerts.push({ severity: 'warn', labelKey: 'autopilot.console.no_go' });
      }
      const engaged = state === 'auto' || state === 'wind' || state === 'route';
      const rudderDeg = rudderRad == null ? 0 : Math.abs((rudderRad * 180) / Math.PI);
      if (engaged && rudderDeg > AutopilotPage.OFF_COURSE_DEG) {
        alerts.push({ severity: 'warn', labelKey: 'autopilot.console.off_course' });
      }
      return alerts;
    }),
  );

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
}
