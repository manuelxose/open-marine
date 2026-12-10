import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';

import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import type { TourStep } from './tour-steps';

@Component({
  selector: 'app-tour-tooltip',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (step(); as s) {
      <div
        class="tour-tooltip"
        [class.center-mode]="position().centered"
        [style.top]="position().top"
        [style.left]="position().left"
        [style.transform]="position().transform"
      >
        <div class="tooltip-header">
          <span class="tooltip-progress">{{ progress().current }} / {{ progress().total }}</span>
          <button class="tooltip-close" (click)="close.emit()" [attr.aria-label]="'Close tour' | translate">✕</button>
        </div>

        <h3 class="tooltip-title">{{ s.title | translate }}</h3>
        <p class="tooltip-desc">{{ s.description | translate }}</p>

        <div class="tooltip-actions">
          <button class="btn-back" (click)="prev.emit()" [disabled]="progress().current === 1">
            {{ 'tour.back' | translate }}
          </button>

          <button class="btn-next" (click)="next.emit()">
            {{
              progress().current === progress().total
                ? ('tour.finish' | translate)
                : ('tour.next' | translate)
            }}
          </button>
        </div>
      </div>
    }
  `,
  styleUrl: './tour-tooltip.component.scss',
})
export class TourTooltipComponent {
  step = input.required<TourStep | null>();
  progress = input.required<{ current: number; total: number }>();
  position = input.required<{ top: string; left: string; transform: string; centered: boolean }>();

  next = output();
  prev = output();
  close = output();
}
