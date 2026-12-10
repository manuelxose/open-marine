import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  OnInit,
  Output,
  inject,
  signal,
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import { AppModalComponent } from '../../../../shared/components/app-modal/app-modal.component';
import { AutopilotFacadeService } from '../../autopilot.facade';
import { AutopilotTuning } from '../../../../data-access/signalk/autopilot/signalk-autopilot.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

const DEFAULT_TUNING: AutopilotTuning = {
  kp: 1.2,
  ki: 0.05,
  kd: 8,
  deadbandDeg: 1,
  rudderLimitDeg: 35,
  pwmMin: 0.15,
  pwmMax: 1,
  currentLimitA: 10,
  voltageCutoff: 11.5,
};

interface Field {
  key: keyof AutopilotTuning;
  label: string;
  step: number;
  hint: string;
}

/**
 * Autopilot calibration overlay: PID + limits tuning (persisted in the engine),
 * a dock-side jog test (STANDBY only) and a software E-stop. Gated controls keep
 * the helm safe; the jog test still runs through the engine safety layer.
 */
@Component({
  selector: 'app-autopilot-calibration',
  standalone: true,
  imports: [FormsModule, AppModalComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './autopilot-calibration.component.html',
  styleUrl: './autopilot-calibration.component.scss',
})
export class AutopilotCalibrationComponent implements OnInit {
  @Output() close = new EventEmitter<void>();

  public facade = inject(AutopilotFacadeService);

  model: AutopilotTuning = { ...DEFAULT_TUNING };
  readonly saving = signal(false);

  private readonly stateSig = signal<string>('standby');
  isStandby(): boolean {
    return this.stateSig() === 'standby';
  }

  readonly pidFields: Field[] = [
    { key: 'kp', label: 'Kp', step: 0.1, hint: 'proportional' },
    { key: 'ki', label: 'Ki', step: 0.01, hint: 'integral (drift)' },
    { key: 'kd', label: 'Kd', step: 0.5, hint: 'damping' },
    { key: 'deadbandDeg', label: 'Deadband', step: 0.5, hint: '° no-action' },
  ];
  readonly limitFields: Field[] = [
    { key: 'rudderLimitDeg', label: 'Rudder limit', step: 1, hint: '° max helm' },
    { key: 'pwmMin', label: 'PWM min', step: 0.05, hint: '0..1 friction floor' },
    { key: 'pwmMax', label: 'PWM max', step: 0.05, hint: '0..1 cap' },
    { key: 'currentLimitA', label: 'Current limit', step: 0.5, hint: 'A overcurrent' },
    { key: 'voltageCutoff', label: 'Voltage cutoff', step: 0.1, hint: 'V low-batt' },
  ];

  ngOnInit(): void {
    this.facade.state$.subscribe((s) => this.stateSig.set(s));
    this.facade.loadTuning().subscribe({
      next: (res) => {
        if (res?.tuning) {
          this.model = { ...DEFAULT_TUNING, ...res.tuning };
        }
      },
      error: () => {
        /* keep defaults if engine unreachable */
      },
    });
  }

  reset(): void {
    this.model = { ...DEFAULT_TUNING };
  }

  save(): void {
    this.saving.set(true);
    this.facade.saveTuning(this.model).subscribe({
      next: (res) => {
        if (res?.tuning) {
          this.model = { ...this.model, ...res.tuning };
        }
        this.saving.set(false);
      },
      error: () => this.saving.set(false),
    });
  }
}
