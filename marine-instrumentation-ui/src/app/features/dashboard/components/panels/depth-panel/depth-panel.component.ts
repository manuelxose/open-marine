import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';

import { PanelCardComponent } from '../../../../../shared/components/panel-card/panel-card.component';
import { SparklineComponent } from '../../../../../shared/components/sparkline/sparkline.component';
import { TranslatePipe } from '../../../../../shared/pipes/translate.pipe';
import {
  DataQualityService,
  type DataQuality,
} from '../../../../../shared/services/data-quality.service';
import type { DepthPanelVm } from '../../../types/dashboard-vm';

@Component({
  selector: 'app-dashboard-depth-panel',
  standalone: true,
  imports: [PanelCardComponent, SparklineComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './depth-panel.component.html',
  styleUrls: ['../dash-panel.css'],
})
export class DepthPanelComponent {
  private readonly qualityService = inject(DataQualityService);

  @Input({ required: true }) vm!: DepthPanelVm;

  trackByMetric(_index: number, item: DepthPanelVm['metrics'][number]): string {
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

  /** The latest sounding is at or above the shallow alarm (both in metres). */
  get isShallow(): boolean {
    const latest = this.vm.series?.at(-1)?.value;
    return latest !== undefined && this.vm.shallowThreshold !== undefined && latest <= this.vm.shallowThreshold;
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
