import { Component, ChangeDetectionStrategy, Input, computed, inject } from '@angular/core';

import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { SimulationFacadeService } from '../../simulation-facade.service';

/**
 * Persistent, cross-page "simulation running" indicator with a one-click abort.
 * The Diagnostics page starts environment-only scenarios (motor/wind/current);
 * the operator then engages the autopilot manually from the Autopilot page and
 * watches the vessel on the Chart — this banner is what lets them stop the
 * environment simulation from wherever they end up, not just from Diagnostics.
 */
@Component({
  selector: 'app-simulation-run-banner',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (vm(); as vm) {
      <div class="sim-run-banner" [class.sim-run-banner--chip]="variant === 'chip'" role="status">
        <span class="sim-run-banner__dot"></span>
        <span class="sim-run-banner__label">{{ 'simulation.run_banner.running' | translate }}</span>
        <span class="sim-run-banner__name">{{ vm.name | translate }}</span>
        <span class="sim-run-banner__time">{{ vm.elapsed }}</span>
        <button type="button" class="sim-run-banner__abort" (click)="abort()">
          {{ 'simulation.run_banner.abort' | translate }}
        </button>
      </div>
    }
  `,
  styleUrl: './simulation-run-banner.component.scss',
})
export class SimulationRunBannerComponent {
  /** 'bar' (default): full-width strip for the app shell. 'chip': compact floating card for the chart overlay. */
  @Input() variant: 'bar' | 'chip' = 'bar';

  private readonly facade = inject(SimulationFacadeService);

  readonly vm = computed(() => {
    const run = this.facade.activeRun();
    if (!run || run.status !== 'running') return null;
    const scenario = this.facade.scenarios().find((item) => item.id === run.scenarioId);
    const totalSeconds = Math.max(0, Math.floor(run.simulatedTimeMs / 1000));
    const minutes = Math.floor(totalSeconds / 60)
      .toString()
      .padStart(2, '0');
    const seconds = (totalSeconds % 60).toString().padStart(2, '0');
    return {
      name: scenario?.name ?? run.scenarioId,
      elapsed: `${minutes}:${seconds}`,
    };
  });

  abort(): void {
    void this.facade.abortActiveRun();
  }
}
