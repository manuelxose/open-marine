import { Component, inject, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { AutopilotFacadeService } from '../../autopilot.facade';
import { DegreesPipe } from '../../../../shared/pipes/degrees.pipe';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { DatapointStoreService } from '../../../../state/datapoints/datapoint-store.service';
import { PATHS } from '@omi/marine-data-contract';

@Component({
  selector: 'app-autopilot-console',
  standalone: true,
  imports: [CommonModule, DegreesPipe, TranslatePipe],
  templateUrl: './autopilot-console.component.html',
  styleUrl: './autopilot-console.component.scss',
})
export class AutopilotConsoleComponent implements OnInit, OnDestroy {
  public facade = inject(AutopilotFacadeService);
  private readonly store = inject(DatapointStoreService);

  rudderAngle = 0;

  private subs: Subscription[] = [];

  ngOnInit(): void {
    // Observe rudder angle (radians → degrees) for the rudder indicator.
    this.subs.push(
      this.store.observe<number>(PATHS.steering.rudderAngle).subscribe({
        next: (dp) => {
          if (dp?.value != null && typeof dp.value === 'number') {
            this.rudderAngle = dp.value * (180 / Math.PI);
          }
        },
      }),
    );
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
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
