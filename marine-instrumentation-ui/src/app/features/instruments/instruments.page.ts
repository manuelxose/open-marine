import { Component, ChangeDetectionStrategy, computed, signal } from '@angular/core';

import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import { InstrumentTileComponent } from '../dashboard/components/instrument-tile/instrument-tile.component';
import {
  INSTRUMENT_CATALOG,
  INSTRUMENT_CATEGORIES,
  getInstrumentsByCategory,
  type InstrumentCategoryId,
  type InstrumentDefinition,
} from './data/instrument-catalog';
import { hasVisualWidget } from './data/visual-widget-map';

type CategoryFilter = 'all' | InstrumentCategoryId;

@Component({
  selector: 'app-instruments-page',
  standalone: true,
  imports: [
    TranslatePipe,
    AppIconComponent,
    InstrumentTileComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './instruments.page.html',
  styleUrl: './instruments.page.scss',
})
export class InstrumentsPage {
  /** All category metadata from the catalog */
  readonly categories = INSTRUMENT_CATEGORIES;

  /** Total catalog count */
  readonly totalCount = INSTRUMENT_CATALOG.length;

  /** Active category filter */
  readonly activeCategory = signal<CategoryFilter>('all');

  /** Filtered instruments based on active category */
  readonly filteredInstruments = computed<InstrumentDefinition[]>(() => {
    const cat = this.activeCategory();
    return cat === 'all' ? INSTRUMENT_CATALOG : getInstrumentsByCategory(cat);
  });

  /** Set the active category filter */
  setCategory(category: CategoryFilter): void {
    this.activeCategory.set(category);
  }

  /** Get instrument count for a category */
  getCategoryCount(category: InstrumentCategoryId): number {
    return getInstrumentsByCategory(category).length;
  }

  /** Check if an instrument has a dedicated visual widget */
  hasVisual(instrumentId: string): boolean {
    return hasVisualWidget(instrumentId);
  }

}
