import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { AutopilotFacadeService } from '../../autopilot.facade';
import { AutopilotState } from '../../../../state/autopilot/autopilot-store.service';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { DegreesPipe } from '../../../../shared/pipes/degrees.pipe';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

/**
 * Compact, collapsible autopilot control for the chart overlay. Collapsed it is
 * a status pill (state + target); expanded it exposes engage/disengage, mode,
 * dodge, a rudder bar and quick telemetry. Reuses AutopilotFacadeService so it
 * stays in sync with the full autopilot page.
 */
@Component({
  selector: 'app-autopilot-chart-control',
  standalone: true,
  imports: [CommonModule, DegreesPipe, TranslatePipe, AppIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './autopilot-chart-control.component.html',
  styleUrl: './autopilot-chart-control.component.scss',
})
export class AutopilotChartControlComponent {
  public facade = inject(AutopilotFacadeService);

  readonly expanded = signal(false);
  readonly steps = [-10, -1, 1, 10];

  readonly state = toSignal(this.facade.state$, { initialValue: 'standby' as AutopilotState });
  readonly fault = toSignal(this.facade.fault$, { initialValue: 'none' });
  private readonly targetHeading = toSignal(this.facade.targetHeadingTrue$, {
    initialValue: undefined,
  });
  private readonly targetWind = toSignal(this.facade.targetWindAngle$, { initialValue: undefined });
  private readonly rudderActual = toSignal(this.facade.rudderAngle$, { initialValue: undefined });
  readonly current = toSignal(this.facade.motorCurrent$, { initialValue: undefined });
  readonly voltage = toSignal(this.facade.batteryVoltage$, { initialValue: undefined });
  readonly routeLeg = toSignal(this.facade.routeActiveLeg$, { initialValue: 0 });
  readonly routeLen = toSignal(this.facade.routeLength$, { initialValue: 0 });
  readonly routeComplete = toSignal(this.facade.routeComplete$, { initialValue: false });

  readonly isEngaged = computed(() => {
    const s = this.state();
    return s === 'auto' || s === 'wind' || s === 'route';
  });
  readonly isFault = computed(() => this.state() === 'fault');

  readonly stateLabel = computed(() => {
    const map: Record<AutopilotState, string> = {
      standby: 'autopilot.state.standby',
      auto: 'autopilot.state.auto',
      wind: 'autopilot.state.wind',
      route: 'autopilot.state.track',
      fault: 'autopilot.state.fault',
      calibration: 'Calibration',
    };
    return map[this.state()];
  });

  readonly targetValue = computed(() =>
    this.state() === 'wind' ? this.targetWind() : this.targetHeading(),
  );
  readonly targetUnit = computed(() => (this.state() === 'wind' ? '°A' : '°T'));

  readonly rudderActualDeg = computed(() => {
    const rad = this.rudderActual();
    return rad === undefined ? null : rad * (180 / Math.PI);
  });

  // Rudder bar: map [-45..45]° to [0..100]% with a centre origin.
  private readonly RUDDER_RANGE = 45;
  readonly rudderFillLeft = computed(() => {
    const deg = this.rudderActualDeg() ?? 0;
    const pct =
      (Math.max(-this.RUDDER_RANGE, Math.min(this.RUDDER_RANGE, deg)) / this.RUDDER_RANGE) * 50;
    return 50 + Math.min(0, pct);
  });
  readonly rudderFillWidth = computed(() => {
    const deg = this.rudderActualDeg() ?? 0;
    return Math.abs(
      (Math.max(-this.RUDDER_RANGE, Math.min(this.RUDDER_RANGE, deg)) / this.RUDDER_RANGE) * 50,
    );
  });

  readonly lowBattery = computed(() => {
    const v = this.voltage();
    return v !== undefined && v < 11.8;
  });

  readonly primaryLabel = computed(() => {
    if (this.isFault()) return 'autopilot.fault.clear';
    return this.isEngaged() ? 'autopilot.console.disengage' : 'autopilot.console.engage';
  });

  onPrimary(): void {
    if (this.isFault()) {
      this.facade.clearFault();
    } else if (this.isEngaged()) {
      this.facade.standby();
    } else {
      this.facade.engageAuto();
    }
  }
}
