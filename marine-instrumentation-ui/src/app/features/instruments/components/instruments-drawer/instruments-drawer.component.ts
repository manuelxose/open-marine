import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { AppDrawerComponent } from '../../../../shared/components/app-drawer/app-drawer.component';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { INSTRUMENT_CATALOG, INSTRUMENT_CATEGORIES, isGauge } from '../../data/instrument-catalog';
import { InstrumentsFacadeService } from '../../instruments-facade.service';
import { InstrumentTileComponent } from '../instrument-tile/instrument-tile.component';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-instruments-drawer',
  standalone: true,
  imports: [DragDropModule, AppDrawerComponent, AppIconComponent, InstrumentTileComponent, TranslatePipe],
  templateUrl: './instruments-drawer.component.html',
  styleUrl: './instruments-drawer.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstrumentsDrawerComponent {
  readonly facade = inject(InstrumentsFacadeService);

  readonly isOpen = input(false);
  readonly close = output<void>();

  readonly isGauge = isGauge;
  readonly editing = signal(false);
  readonly available = computed(() => {
    const shown = this.facade.instruments();
    return INSTRUMENT_CATEGORIES.map((cat) => ({
      ...cat,
      items: INSTRUMENT_CATALOG.filter((i) => i.category === cat.id && !shown.includes(i)),
    })).filter((cat) => cat.items.length > 0);
  });
}
