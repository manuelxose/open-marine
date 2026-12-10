import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PanelCardComponent } from '../../../../../shared/components/panel-card/panel-card.component';
import { SparklineComponent } from '../../../../../shared/components/sparkline/sparkline.component';
import { WindDialComponent } from '../../../../../shared/components/dials/wind-dial.component';
import { TranslatePipe } from '../../../../../shared/pipes/translate.pipe';
import { DataQualityService, type DataQuality } from '../../../../../shared/services/data-quality.service';
import type { WindPanelVm } from '../../../types/dashboard-vm';

@Component({
  selector: 'app-dashboard-wind-panel',
  standalone: true,
  imports: [CommonModule, PanelCardComponent, SparklineComponent, TranslatePipe, WindDialComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './wind-panel.component.html',
  styleUrls: ['../dash-panel.css', './wind-panel.component.css'],
})
export class WindPanelComponent {
  private readonly qualityService = inject(DataQualityService);

  @Input({ required: true }) vm!: WindPanelVm;

  get awa(): { value: string; unit: string } {
    const metric = this.vm.metrics[1];
    return metric && this.showUnit(metric.value) ? metric : { value: '---', unit: '' };
  }

  trackByMetric(_index: number, item: WindPanelVm['metrics'][number]): string {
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
