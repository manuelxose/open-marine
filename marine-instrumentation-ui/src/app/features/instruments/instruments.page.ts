import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { InstrumentTileComponent } from './components/instrument-tile/instrument-tile.component';
import { INSTRUMENT_CATALOG, INSTRUMENT_CATEGORIES, isGauge, type InstrumentCategoryId } from './data/instrument-catalog';
import { InstrumentReadingsService } from './instrument-readings.service';

@Component({
  selector: 'app-instruments-page',
  standalone: true,
  imports: [TranslatePipe, InstrumentTileComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './instruments.page.html',
  styleUrl: './instruments.page.scss',
})
export class InstrumentsPage {
  private readonly service = inject(InstrumentReadingsService);

  readonly categories = INSTRUMENT_CATEGORIES;
  readonly total = INSTRUMENT_CATALOG.length;
  readonly isGauge = isGauge;
  readonly category = signal<'all' | InstrumentCategoryId>('all');

  readonly liveCount = computed(
    () => [...this.service.readings().values()].filter((r) => r.quality === 'good' || r.quality === 'warn').length,
  );
  readonly tone = computed(() => (this.liveCount() === 0 ? 'alert' : 'ok'));

  /** Ids with no source on this boat, as one string so the groups only change when the set does. */
  private readonly missingIds = computed(() =>
    this.service.settled()
      ? [...this.service.readings()].filter(([, r]) => r.quality === 'missing').map(([id]) => id).join(' ')
      : '',
  );

  /** Instruments without a sensor are named under their group instead of filling it with dashes. */
  readonly groups = computed(() => {
    const missing = new Set(this.missingIds().split(' '));
    return INSTRUMENT_CATEGORIES.filter((cat) => this.category() === 'all' || cat.id === this.category()).map((cat) => {
      const items = INSTRUMENT_CATALOG.filter((i) => i.category === cat.id);
      return {
        ...cat,
        connected: items.filter((i) => !missing.has(i.id)),
        missing: items.filter((i) => missing.has(i.id)),
      };
    });
  });
}
