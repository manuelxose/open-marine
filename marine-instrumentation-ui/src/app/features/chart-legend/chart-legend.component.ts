import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  computed,
  signal,
} from '@angular/core';

import { FormsModule } from '@angular/forms';

import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import { AppModalComponent } from '../../shared/components/app-modal/app-modal.component';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { LegendSymbolComponent } from './components/legend-symbol/legend-symbol.component';
import { LEGEND_CATEGORIES, LegendCategoryId } from './chart-legend-data';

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

  readonly categories = LEGEND_CATEGORIES;

  // ── State ──────────────────────────────────────────────────
  readonly selectedCategoryId = signal<LegendCategoryId>('omi-symbols');
  readonly searchTerm = signal('');

  readonly selectedCategory = computed(() =>
    this.categories.find((c) => c.id === this.selectedCategoryId()),
  );

  readonly searchResults = computed(() => {
    const term = this.searchTerm();
    if (!term || term.length < 2) return null;
    const normalized = term.toLowerCase();

    return this.categories.flatMap((cat) =>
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
