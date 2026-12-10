import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';

import { PanelCardComponent } from '../../../../../shared/components/panel-card/panel-card.component';
import { SparklineComponent } from '../../../../../shared/components/sparkline/sparkline.component';
import { TranslatePipe } from '../../../../../shared/pipes/translate.pipe';
import {
  DataQualityService,
  type DataQuality,
} from '../../../../../shared/services/data-quality.service';
import type { PowerPanelVm } from '../../../types/dashboard-vm';

@Component({
  selector: 'app-dashboard-power-panel',
  standalone: true,
  imports: [PanelCardComponent, SparklineComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './power-panel.component.html',
  styleUrls: ['../dash-panel.css'],
})
export class PowerPanelComponent {
  private readonly qualityService = inject(DataQualityService);

  @Input({ required: true }) vm!: PowerPanelVm;

  trackByMetric(_index: number, item: PowerPanelVm['metrics'][number]): string {
    return item.label;
  }

  get panelQuality(): DataQuality {
    if (!this.vm) {
      return 'missing';
    }
    if (this.vm.error) {
      return 'stale';
    }
    if (this.vm.isLoading) {
      return 'warn';
    }
    if (this.vm.metrics.length === 0) {
      return 'missing';
    }
    return this.qualityService.getQuality(this.vm.updatedAt ?? null);
  }

  /** Rough 12 V lead-acid charge from resting voltage: 11.4 V ≈ empty, 12.6 V ≈ full. */
  get chargePercent(): number | null {
    const volts = this.vm.series?.at(-1)?.value;
    if (volts === undefined || this.isUnavailable) return null;
    return Math.round(Math.max(0, Math.min(100, ((volts - 11.4) * 100) / 1.2)));
  }

  get chargeTone(): 'ok' | 'warn' | 'alert' {
    const pct = this.chargePercent ?? 100;
    if (pct < 20) return 'alert';
    return pct < 50 ? 'warn' : 'ok';
  }

  get isUnavailable(): boolean {
    return this.panelQuality === 'stale' || this.panelQuality === 'missing';
  }

  displayValue(value: string): string {
    return this.isUnavailable ? '---' : value;
  }

  showUnit(value: string): boolean {
    if (this.isUnavailable) {
      return false;
    }
    return value !== '--' && value !== '---';
  }
}
