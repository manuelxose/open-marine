import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { interval, map, share } from 'rxjs';

import { TranslatePipe } from '../../pipes/translate.pipe';
import { DataQualityService, type DataQuality } from '../../services/data-quality.service';
import { formatDataAge } from '../../../core/formatting/formatters';

/** One clock for every panel on the page. */
const clock$ = interval(1000).pipe(map(() => Date.now()), share());

@Component({
  selector: 'app-shared-panel-card',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './panel-card.component.html',
  styleUrls: ['./panel-card.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelCardComponent {
  private readonly qualityService = inject(DataQualityService);

  @Input() title = '';
  @Input() subtitle = '';
  @Input() statusLabel = '';
  @Input() statusTone: 'ok' | 'warn' | 'alert' | 'neutral' = 'neutral';
  @Input() loading = false;
  @Input() error: string | undefined;
  /** Timestamp of the newest reading; shows the data-age stamp. Omit for panels without one. */
  @Input() updatedAt: number | null | undefined = undefined;

  /** Re-reads the age every second, also when no new data arrives (that is when it matters). */
  protected readonly now = toSignal(clock$, { initialValue: Date.now() });

  protected get hasStamp(): boolean {
    return this.updatedAt !== undefined;
  }

  protected quality(): DataQuality {
    this.now();
    return this.qualityService.getQuality(this.updatedAt);
  }

  protected age(): string {
    return this.updatedAt ? formatDataAge(this.now() - this.updatedAt) : 'no data';
  }
}
