import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';

import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import { AppModalComponent } from '../../shared/components/app-modal/app-modal.component';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { LegendSymbolComponent } from './components/legend-symbol/legend-symbol.component';
import { LEGEND_CATEGORIES, LegendCategoryId } from './chart-legend-data';
import { encLegendCategory } from './enc-legend';
import { encDisplaySettings } from '../../data-access/chart/enc-style';
import { ChartSettingsService } from '../../state/chart/chart-settings.service';
import { PreferencesService } from '../../core/preferences/preferences.service';

@Component({
  selector: 'app-chart-legend',
  standalone: true,
  imports: [FormsModule, AppIconComponent, AppModalComponent, LegendSymbolComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chart-legend.component.html',
  styleUrl: './chart-legend.component.scss',
})
export class ChartLegendComponent {
  @Input() isOpen = false;
  @Output() close = new EventEmitter<void>();

  private readonly chartSettingsService = inject(ChartSettingsService);
  private readonly preferences = inject(PreferencesService);
  private readonly chartSettings = toSignal(this.chartSettingsService.settings$, { initialValue: this.chartSettingsService.snapshot });
  private readonly prefs = toSignal(this.preferences.prefs$, { initialValue: this.preferences.snapshot });

  /** Static categories plus the ENC one, rebuilt whenever the palette or depth contours change. */
  readonly categories = computed(() => {
    const enc = encLegendCategory(encDisplaySettings(this.chartSettings(), this.prefs()));
    const index = LEGEND_CATEGORIES.findIndex((category) => category.id === 'zones');
    return [...LEGEND_CATEGORIES.slice(0, index), enc, ...LEGEND_CATEGORIES.slice(index)];
  });

  // ── State ──────────────────────────────────────────────────
  readonly selectedCategoryId = signal<LegendCategoryId>('omi-symbols');
  readonly searchTerm = signal('');

  readonly selectedCategory = computed(() =>
    this.categories().find((c) => c.id === this.selectedCategoryId()),
  );

  readonly searchResults = computed(() => {
    const term = this.searchTerm();
    if (!term || term.length < 2) return null;
    const normalized = term.toLowerCase();

    return this.categories().flatMap((cat) =>
      cat.entries
        .filter((entry) => {
          const tokens = [
            ...(entry.searchTokens ?? []),
            entry.id.replace(/_/g, ' '),
            entry.standard ?? '',
          ]
            .join(' ')
            .toLowerCase();
          return tokens.includes(normalized);
        })
        .map((entry) => ({ category: cat, entry })),
    );
  });

  readonly isSearching = computed(() => (this.searchTerm()?.length ?? 0) >= 2);

  // ── Actions ────────────────────────────────────────────────

  selectCategory(id: LegendCategoryId): void {
    this.selectedCategoryId.set(id);
    this.searchTerm.set('');
  }

  clearSearch(): void {
    this.searchTerm.set('');
  }

  onSearchChange(term: string): void {
    this.searchTerm.set(term);
  }
}
