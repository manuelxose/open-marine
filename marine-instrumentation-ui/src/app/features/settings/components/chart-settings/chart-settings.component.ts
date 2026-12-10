import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  ChartSettingsService,
  VESSEL_TYPE_KEYS,
  VESSEL_TYPE_LABELS,
  type EncLayerConfig,
  type WindVectorSource,
} from '../../../../state/chart/chart-settings.service';
import { ChartFacadeService } from '../../../chart/services/chart-facade.service';
import { AppToggleComponent } from '../../../../shared/components/app-toggle/app-toggle.component';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-chart-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, AppToggleComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chart-settings.component.html',
  styleUrls: ['../../settings-panel.scss', './chart-settings.component.scss'],
})
export class ChartSettingsComponent {
  readonly chartSettingsService = inject(ChartSettingsService);
  readonly chartFacade = inject(ChartFacadeService);
  readonly vesselTypeKeys = VESSEL_TYPE_KEYS;
  readonly vesselTypeLabels = VESSEL_TYPE_LABELS;
  readonly iconSizeOptions = [
    { label: 'S', value: 0.75 },
    { label: 'M', value: 0.9 },
    { label: 'L', value: 1.15 },
    { label: 'XL', value: 1.4 },
  ];
  readonly windVectorSourceOptions: { label: string; value: WindVectorSource }[] = [
    { label: 'True Wind', value: 'true' },
    { label: 'Apparent Wind', value: 'apparent' },
  ];

  toNumber(value: unknown, fallback: number): number {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === 'string') {
      const parsed = Number.parseFloat(value);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
    return fallback;
  }

  toNullableNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const parsed = this.toNumber(value, Number.NaN);
    return Number.isFinite(parsed) ? parsed : null;
  }

  setSafetyDepth(value: unknown): void {
    this.setDepthContour('safetyDepth', value);
  }

  setDepthContour(key: 'shallowContour' | 'safetyDepth' | 'deepContour', value: unknown): void {
    const current = this.chartSettingsService.snapshot[key];
    this.chartFacade.setDepthContours({ [key]: this.toNumber(value, current) });
  }

  toggleEncLayer(key: keyof EncLayerConfig): void {
    const current = this.chartSettingsService.snapshot.encLayers;
    this.chartFacade.updateEncLayers({ [key]: !current[key] });
  }
}
