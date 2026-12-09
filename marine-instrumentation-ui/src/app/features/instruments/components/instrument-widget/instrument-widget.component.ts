import { Component, ChangeDetectionStrategy, Input, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { combineLatest, map, of, switchMap, timer } from 'rxjs';
import { PATHS } from '@omi/marine-data-contract';
import type { DataPoint } from '../../../../core/models/datapoint.models';
import { DataQualityService, type DataQuality } from '../../../../shared/services/data-quality.service';
import { DatapointStoreService } from '../../../../state/datapoints/datapoint-store.service';
import type { InstrumentDefinition } from '../../data/instrument-catalog';

interface TileView {
  value: number | null;
  display: string;
  quality: DataQuality;
}

const MISSING: TileView = { value: null, display: '---', quality: 'missing' };

@Component({
  selector: 'omi-instrument-widget',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    <div
      class="instrument-tile"
      [class.instrument-tile--compact]="compact"
      [class.instrument-tile--wide]="config.displayType === 'analog-linear'"
      [class.instrument-tile--stale]="v.quality === 'stale'"
      [attr.data-quality]="v.quality"
    >
      @if (!compact) {
        <span class="instrument-tile__label">{{ config.label }}</span>
      }

      @if (config.displayType === 'analog-linear' && config.minValue != null && config.maxValue != null) {
        <div class="instrument-tile__gauge">
          <div class="instrument-tile__bar-track">
            <div
              class="instrument-tile__bar-fill"
              [style.width.%]="barPercent(v.value)"
              [attr.data-level]="barLevel(v.value)"
            ></div>
          </div>
        </div>
      }

      <div class="instrument-tile__value-group" role="status" [attr.aria-label]="config.label + ' ' + v.display + ' ' + config.unit">
        <span class="instrument-tile__value">{{ v.display }}</span>
        <span class="instrument-tile__unit" [class.instrument-tile__unit--deg]="config.unit.startsWith('°') && config.unit !== '°C'">{{ config.unit }}</span>
      </div>
    </div>
  `,
  styleUrl: './instrument-widget.component.scss',
})
export class InstrumentWidgetComponent {
  private readonly store = inject(DatapointStoreService);
  private readonly dataQuality = inject(DataQualityService);
  private readonly config$ = signal<InstrumentDefinition | null>(null);

  @Input({ required: true }) set config(value: InstrumentDefinition) {
    this.config$.set(value);
  }
  get config(): InstrumentDefinition {
    return this.config$()!;
  }
  @Input() compact = false;

  // Re-evaluated every second so a feed that stops goes stale instead of freezing.
  readonly view = toSignal(
    toObservable(this.config$).pipe(
      switchMap((cfg) =>
        cfg?.path
          ? combineLatest([this.store.observe<unknown>(cfg.path), timer(0, 1000)]).pipe(
              map(([dp]) => this.toView(cfg, dp)),
            )
          : of(MISSING),
      ),
    ),
    { initialValue: MISSING },
  );

  barPercent(value: number | null): number {
    const { minValue, maxValue } = this.config;
    if (value === null || minValue == null || maxValue == null || maxValue <= minValue) return 0;
    return Math.max(0, Math.min(100, ((value - minValue) / (maxValue - minValue)) * 100));
  }

  barLevel(value: number | null): 'ok' | 'warn' | 'danger' {
    const c = this.config;
    if (value === null) return 'ok';
    if ((c.dangerLow != null && value <= c.dangerLow) || (c.dangerHigh != null && value >= c.dangerHigh)) return 'danger';
    if ((c.warnLow != null && value <= c.warnLow) || (c.warnHigh != null && value >= c.warnHigh)) return 'warn';
    return 'ok';
  }

  private toView(cfg: InstrumentDefinition, dp: DataPoint<unknown> | undefined): TileView {
    if (!dp) return MISSING;
    const quality = this.dataQuality.getQuality(dp.timestamp);
    if (quality === 'stale' || quality === 'missing') return { value: null, display: '---', quality };
    if (typeof dp.value === 'string' && dp.value.trim()) {
      return { value: null, display: dp.value.toUpperCase(), quality };
    }
    const raw = extractNumericValue(cfg, dp.value);
    if (raw === null) return MISSING;
    const value = siToDisplayUnits(raw, cfg.unit, cfg.minValue === 0 && cfg.maxValue === 360);
    return { value, display: value.toFixed(cfg.decimals ?? 1), quality };
  }
}

function extractNumericValue(cfg: InstrumentDefinition, value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (cfg.path !== PATHS.navigation.attitude || !value || typeof value !== 'object') return null;
  const attitude = value as { roll?: unknown; pitch?: unknown; yaw?: unknown };
  const component = cfg.id === 'heel' ? attitude.roll : cfg.id === 'pitch' ? attitude.pitch : attitude.yaw;
  return typeof component === 'number' && Number.isFinite(component) ? component : null;
}

/**
 * Signal K publishes SI units; the catalog `unit` is the display unit.
 * Converts one SI value into that display unit (unknown units pass through).
 */
export function siToDisplayUnits(value: number, displayUnit: string, wrap360 = false): number {
  const unit = displayUnit.trim().toLowerCase();
  if (unit === '°c') return value - 273.15; // K
  if (unit.startsWith('°')) {
    const deg = (value * 180) / Math.PI; // rad
    return wrap360 ? ((deg % 360) + 360) % 360 : deg;
  }
  switch (unit) {
    case 'kts':
    case 'kt':
    case 'kn':
      return value * 1.94384; // m/s
    case 'km/h':
      return value * 3.6; // m/s
    case 'ft':
      return value * 3.28084; // m
    case 'rpm':
      return value * 60; // Hz
    case 'hpa':
      return value / 100; // Pa
    case 'bar':
      return value / 100_000; // Pa
    case '%':
      return value * 100; // ratio 0–1
    case 'l/h':
      return value * 3_600_000; // m³/s
    case 'h':
      return value / 3600; // s
    case 'nm':
      return value / 1852; // m
    default:
      return value;
  }
}
