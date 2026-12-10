import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { formatDataAge } from '../../../../core/formatting/formatters';
import { GaugeDialComponent } from '../../../../shared/components/dials/gauge-dial.component';
import { HeadingDialComponent } from '../../../../shared/components/dials/heading-dial.component';
import { WindDialComponent } from '../../../../shared/components/dials/wind-dial.component';
import { SparklineComponent } from '../../../../shared/components/sparkline/sparkline.component';
import { isGauge, type InstrumentDefinition } from '../../data/instrument-catalog';
import { InstrumentReadingsService } from '../../instrument-readings.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

const VIEW_KEY = 'omi-instrument-view-';

/** One catalogue instrument as a display cell. The only renderer for the Instruments page, the dashboard and the chart drawer. */
@Component({
  selector: 'app-instrument-tile',
  standalone: true,
  imports: [TranslatePipe, GaugeDialComponent, HeadingDialComponent, WindDialComponent, SparklineComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './instrument-tile.component.html',
  styleUrl: './instrument-tile.component.css',
})
export class InstrumentTileComponent {
  private readonly service = inject(InstrumentReadingsService);

  readonly instrument = input.required<InstrumentDefinition>();
  /** Shows round gauges as a single-row figure, without the view switch. */
  readonly compact = input(false);
  /** Replaces the catalogue's English name on translated pages. */
  readonly label = input<string>();
  readonly name = computed(() => this.label() ?? this.instrument().label);

  readonly reading = computed(() => this.service.readings().get(this.instrument().id) ?? null);
  readonly trend = computed(() => this.service.history().get(this.instrument().id) ?? []);
  readonly round = computed(() => !this.compact() && ['dial', 'compass', 'wind'].includes(this.instrument().display));
  readonly tall = computed(() => !this.compact() && isGauge(this.instrument()));
  readonly asFigure = signal(false);
  readonly display = computed(() =>
    isGauge(this.instrument()) && (this.compact() || (this.asFigure() && this.round())) ? 'digital' : this.instrument().display,
  );
  /** Bearings jump at north and clock times only count down: neither makes a readable trend. */
  readonly hasTrend = computed(() => {
    const format = this.instrument().format ?? 'number';
    return format === 'number' && !['level', 'center'].includes(this.display()) && this.trend().length > 1;
  });
  readonly age = computed(() => {
    const reading = this.reading();
    return reading?.quality === 'stale' && reading.timestamp ? formatDataAge(Date.now() - reading.timestamp) : null;
  });

  /** Position of the value along a level or centre-zero scale, 0-100. */
  readonly percent = computed(() => {
    const reading = this.reading();
    if (!reading || reading.value === null) return null;
    const { min, max } = reading.scale;
    return Math.max(0, Math.min(100, ((reading.value - min) / (max - min)) * 100));
  });

  constructor() {
    effect(() => this.asFigure.set(this.storedView(this.instrument().id) === 'numeric'));
  }

  toggleView(): void {
    this.asFigure.update((on) => !on);
    try {
      localStorage.setItem(VIEW_KEY + this.instrument().id, this.asFigure() ? 'numeric' : 'visual');
    } catch {
      // Private mode: the choice lasts until the page is left.
    }
  }

  private storedView(id: string): string | null {
    try {
      return localStorage.getItem(VIEW_KEY + id);
    } catch {
      return null;
    }
  }
}
