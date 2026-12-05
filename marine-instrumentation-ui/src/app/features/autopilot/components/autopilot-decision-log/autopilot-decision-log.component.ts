import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AutopilotDecisionLogService,
  DecisionEntry,
  DecisionSeverity,
} from '../../autopilot-decision-log.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

type Filter = 'all' | DecisionSeverity;

/**
 * Enterprise autopilot "Decision Log": a live, operator-facing timeline of the
 * decisions the pilot takes (engage/refuse, faults, no-go, wind hazards, route
 * advance, XTE corrections) and — critically — when TRACK is engaged without an
 * active course. Copy comes from i18n; numeric detail is rendered verbatim.
 */
@Component({
  selector: 'app-autopilot-decision-log',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './autopilot-decision-log.component.html',
  styleUrl: './autopilot-decision-log.component.scss',
})
export class AutopilotDecisionLogComponent {
  readonly log = inject(AutopilotDecisionLogService);

  readonly open = signal(true);
  readonly filter = signal<Filter>('all');
  readonly filters: Filter[] = ['all', 'action', 'warn', 'critical', 'info'];

  toggle(el: HTMLDetailsElement): void {
    queueMicrotask(() => this.open.set(el.open));
  }

  visible(entries: DecisionEntry[]): DecisionEntry[] {
    const f = this.filter();
    return f === 'all' ? entries : entries.filter((e) => e.severity === f);
  }
}
