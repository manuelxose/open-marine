import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { HeadingDialComponent } from '../../../../shared/components/dials/heading-dial.component';
import { InstrumentReadingsService } from '../../../instruments/instrument-readings.service';
import { AutopilotFacadeService } from '../../autopilot.facade';

/** Heading dial with the autopilot's target as a hollow mark while it is steering to a heading. */
@Component({
  selector: 'app-autopilot-compass',
  standalone: true,
  imports: [HeadingDialComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-heading-dial [name]="'Heading' | translate" [bearingDeg]="heading()" [bugDeg]="target()" />`,
  styles: ':host { display: block; width: 100%; height: 100%; } app-heading-dial { height: 100%; }',
})
export class AutopilotCompassComponent {
  private readonly readings = inject(InstrumentReadingsService).readings;
  private readonly state = toSignal(inject(AutopilotFacadeService).state$, { initialValue: 'standby' as const });

  readonly heading = computed(() => this.readings().get('hdg_true')?.value ?? null);
  // In standby and wind modes the published heading target is not what the pilot steers to.
  readonly target = computed(() =>
    this.state() === 'auto' || this.state() === 'route' ? (this.readings().get('ap_heading')?.value ?? null) : null,
  );
}
