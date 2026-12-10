import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AutopilotFacadeService } from '../../autopilot.facade';
import { formatAngleDegrees, formatBowAngle } from '../../../../core/formatting/formatters';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-autopilot-console',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  templateUrl: './autopilot-console.component.html',
  styleUrl: './autopilot-console.component.scss',
})
export class AutopilotConsoleComponent {
  public facade = inject(AutopilotFacadeService);

  readonly steps = [-10, -1, 1, 10];

  /** Heading targets read 000-359 true; wind targets read as an angle off the bow with its side. */
  formatTarget(state: string, heading: number | null | undefined, wind: number | null | undefined): { value: string; unit: string } {
    return state === 'wind' ? formatBowAngle(wind) : { value: formatAngleDegrees(heading).value.replace('360', '000'), unit: '°T' };
  }

  /** i18n key for the engage/disengage/clear-fault button label. */
  engageLabelKey(state: string): string {
    if (state === 'fault') {
      return 'autopilot.fault.clear';
    }
    return state !== 'standby' ? 'autopilot.console.disengage' : 'autopilot.console.engage';
  }

  /** i18n key for the status chip reflecting the engine state. */
  stateLabelKey(state: string): string {
    const map: Record<string, string> = {
      standby: 'autopilot.state.standby',
      auto: 'autopilot.state.auto',
      wind: 'autopilot.state.wind',
      route: 'autopilot.state.track',
      fault: 'autopilot.state.fault',
    };
    return map[state] ?? 'autopilot.state.standby';
  }

  onEngageToggle(state: string): void {
    if (state === 'fault') {
      this.facade.clearFault();
    } else if (state !== 'standby') {
      this.facade.standby();
    } else {
      this.facade.engageAuto();
    }
  }
}
