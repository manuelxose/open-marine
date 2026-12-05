import {
  Component,
  ChangeDetectionStrategy,
  Input,
  OnInit,
  OnDestroy,
  inject,
} from '@angular/core';

import { Subscription } from 'rxjs';
import { PATHS } from '@omi/marine-data-contract';
import { DatapointStoreService } from '../../../../state/datapoints/datapoint-store.service';
import type { InstrumentDefinition } from '../../data/instrument-catalog';

type DataQuality = 'good' | 'stale' | 'missing';

@Component({
  selector: 'omi-instrument-widget',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="instrument-tile"
      [class.instrument-tile--compact]="compact"
      [class.instrument-tile--wide]="config.displayType === 'analog-linear'"
      [class.instrument-tile--stale]="quality === 'stale'"
      [attr.data-quality]="quality"
    >
      <span class="instrument-tile__label">{{ config.label }}</span>

      <div class="instrument-tile__gauge">
        <!-- Linear bar for analog-linear -->
        @if (
          config.displayType === 'analog-linear' &&
          config.minValue != null &&
          config.maxValue != null
        ) {
          <div class="instrument-tile__bar-track">
            <div
              class="instrument-tile__bar-fill"
              [style.width.%]="barPercent"
              [attr.data-level]="barLevel"
            ></div>
          </div>
        }
      </div>

      <div class="instrument-tile__value-group">
        <span class="instrument-tile__value">{{ displayValue }}</span>
        <span class="instrument-tile__unit">{{ config.unit }}</span>
      </div>
    </div>
  `,
  styleUrl: './instrument-widget.component.scss',
})
export class InstrumentWidgetComponent implements OnInit, OnDestroy {
  @Input() config!: InstrumentDefinition;
  @Input() compact = false;

  private readonly store = inject(DatapointStoreService);
  private sub?: Subscription;

  rawValue: number | null = null;
  timestamp = 0;
  quality: DataQuality = 'missing';

  private readonly STALE_MS = 5000;

  get displayValue(): string {
    if (this.quality === 'missing' || this.rawValue === null) return '---';
    if (this.quality === 'stale') return '---';
    const decimals = this.config.decimals ?? 1;
    return this.rawValue.toFixed(decimals);
  }

  get barPercent(): number {
    if (this.rawValue === null || this.config.minValue == null || this.config.maxValue == null)
      return 0;
    const range = this.config.maxValue - this.config.minValue;
    if (range <= 0) return 0;
    const pct = ((this.rawValue - this.config.minValue) / range) * 100;
    return Math.max(0, Math.min(100, pct));
  }

  get barLevel(): 'ok' | 'warn' | 'danger' {
    if (this.rawValue === null) return 'ok';
    if (
      (this.config.dangerLow != null && this.rawValue <= this.config.dangerLow) ||
      (this.config.dangerHigh != null && this.rawValue >= this.config.dangerHigh)
    )
      return 'danger';
    if (
      (this.config.warnLow != null && this.rawValue <= this.config.warnLow) ||
      (this.config.warnHigh != null && this.rawValue >= this.config.warnHigh)
    )
      return 'warn';
    return 'ok';
  }

  ngOnInit(): void {
    if (!this.config.path) return;

    this.sub = this.store.observe<unknown>(this.config.path).subscribe({
      next: (dp) => {
        if (!dp) {
          this.quality = 'missing';
          this.rawValue = null;
          return;
        }
        const val = this.extractNumericValue(dp.value);
        if (val === null) {
          this.quality = 'missing';
          this.rawValue = null;
          return;
        }
        this.rawValue = this.toDisplayUnits(val);
        this.timestamp =
          typeof dp.timestamp === 'string'
            ? Date.parse(dp.timestamp)
            : (dp.timestamp as unknown as number);

        const age = Date.now() - this.timestamp;
        this.quality = age > this.STALE_MS ? 'stale' : 'good';
      },
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  private extractNumericValue(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }

    if (this.config.path !== PATHS.navigation.attitude || !value || typeof value !== 'object') {
      return null;
    }

    const attitude = value as { roll?: unknown; pitch?: unknown; yaw?: unknown };
    const component =
      this.config.id === 'heel'
        ? attitude.roll
        : this.config.id === 'pitch'
          ? attitude.pitch
          : attitude.yaw;

    if (typeof component !== 'number' || !Number.isFinite(component)) {
      return null;
    }

    return component;
  }

  private toDisplayUnits(value: number): number {
    const unit = this.config.unit.trim().toLowerCase();
    if (unit.includes('°')) {
      const deg = (value * 180) / Math.PI;
      if (this.config.minValue === 0 && this.config.maxValue === 360) {
        return this.normalizeHeadingDegrees(deg);
      }
      return deg;
    }
    if (unit === 'kts' || unit === 'kt' || unit === 'kn') {
      return value * 1.94384;
    }
    return value;
  }

  private normalizeHeadingDegrees(value: number): number {
    let deg = value;
    deg %= 360;
    if (deg < 0) {
      deg += 360;
    }
    return deg;
  }
}
