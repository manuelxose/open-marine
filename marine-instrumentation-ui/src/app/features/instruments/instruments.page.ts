import { Component, ChangeDetectionStrategy, computed, signal } from '@angular/core';

import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import { InstrumentWidgetComponent } from './components/instrument-widget/instrument-widget.component';
import { InstrumentContainerComponent } from './widgets/instrument-container/instrument-container.component';
import { CompassWidgetComponent } from './widgets/compass-widget/compass-widget.component';
import { SpeedometerWidgetComponent } from './widgets/speedometer-widget/speedometer-widget.component';
import { DepthGaugeWidgetComponent } from './widgets/depth-gauge-widget/depth-gauge-widget.component';
import { DepthWidgetComponent } from './widgets/depth-widget/depth-widget.component';
import { WindWidgetComponent } from './widgets/wind-widget/wind-widget.component';
import { RudderWidgetComponent } from './widgets/rudder-widget/rudder-widget.component';
import { EngineRpmWidgetComponent } from './widgets/engine-rpm-widget/engine-rpm-widget.component';
import { TankWidgetComponent } from './widgets/tank-widget/tank-widget.component';
import { BatteryWidgetComponent } from './widgets/battery-widget/battery-widget.component';
import { MeteoWidgetComponent } from './widgets/meteo-widget/meteo-widget.component';
import { CogInstrumentComponent } from './widgets/cog-instrument/cog-instrument.component';
import { PositionInstrumentComponent } from './widgets/position-instrument/position-instrument.component';
import { GpsStatusInstrumentComponent } from './widgets/gps-status-instrument/gps-status-instrument.component';
import { AutopilotCompassComponent } from '../autopilot/components/autopilot-compass/autopilot-compass.component';
import {
  INSTRUMENT_CATALOG,
  INSTRUMENT_CATEGORIES,
  getInstrumentsByCategory,
  type InstrumentCategoryId,
  type InstrumentDefinition,
} from './data/instrument-catalog';
import {
  hasVisualWidget,
  getVisualWidgetType,
  type VisualWidgetType,
} from './data/visual-widget-map';

type CategoryFilter = 'all' | InstrumentCategoryId;

@Component({
  selector: 'app-instruments-page',
  standalone: true,
  imports: [
    TranslatePipe,
    AppIconComponent,
    InstrumentWidgetComponent,
    InstrumentContainerComponent,
    CompassWidgetComponent,
    SpeedometerWidgetComponent,
    DepthGaugeWidgetComponent,
    DepthWidgetComponent,
    WindWidgetComponent,
    RudderWidgetComponent,
    EngineRpmWidgetComponent,
    TankWidgetComponent,
    BatteryWidgetComponent,
    MeteoWidgetComponent,
    CogInstrumentComponent,
    PositionInstrumentComponent,
    GpsStatusInstrumentComponent,
    AutopilotCompassComponent,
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

  /** Get the visual widget type for an instrument, or null */
  getVisualType(instrumentId: string): VisualWidgetType | null {
    return getVisualWidgetType(instrumentId);
  }
}
