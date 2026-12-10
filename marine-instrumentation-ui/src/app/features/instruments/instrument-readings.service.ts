import { PATHS } from '@omi/marine-data-contract';
import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { timer } from 'rxjs';
import type { DataPoint, HistoryPoint } from '../../core/models/datapoint.models';
import { PreferencesService } from '../../core/preferences/preferences.service';
import { DataQualityService } from '../../shared/services/data-quality.service';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import { VesselProfileService } from '../../state/vessel/vessel-profile.service';
import { estimateLeeway } from './data/derived-values';
import { INSTRUMENT_CATALOG } from './data/instrument-catalog';
import { readInstrument, type InstrumentReading } from './data/instrument-reading';

const TICK_MS = 500;
const TICKS_PER_SAMPLE = 4;
const TREND_SAMPLES = 150; // 5 minutes
const SETTLE_TICKS = 10;

/**
 * Reads the whole catalogue twice a second, so a feed that stops goes stale instead of freezing, and keeps
 * a 5-minute trend of each figure. shortcut: trends start when an instrument is first shown after loading
 * the app; move them to the datapoint store if they must cover the time before that.
 */
@Injectable({ providedIn: 'root' })
export class InstrumentReadingsService {
  private readonly store = inject(DatapointStoreService);
  private readonly quality = inject(DataQualityService);
  private readonly preferences = inject(PreferencesService);
  private readonly vessel = inject(VesselProfileService);
  private readonly trends = new Map<string, HistoryPoint[]>();
  private units = '';

  readonly readings = signal<ReadonlyMap<string, InstrumentReading>>(new Map());
  readonly history = signal<ReadonlyMap<string, HistoryPoint[]>>(new Map());
  /** False during the first seconds, while the server is still sending its paths one by one. */
  readonly settled = signal(false);

  constructor() {
    timer(0, TICK_MS)
      .pipe(takeUntilDestroyed())
      .subscribe((tick) => this.update(tick));
  }

  private update(tick: number): void {
    const now = Date.now();
    const { units } = this.preferences.snapshot;
    const readings = new Map(
      INSTRUMENT_CATALOG.map((def) => [
        def.id,
        readInstrument(def, (path) => this.read(path), units, (ts) => this.quality.getQuality(ts), now),
      ]),
    );
    this.readings.set(readings);
    if (tick === SETTLE_TICKS) this.settled.set(true);
    if (tick % TICKS_PER_SAMPLE === 0) this.sample(readings, now, `${units.speed} ${units.depth}`);
  }

  /** A boat without a leeway sensor gets the estimate from its heel, when the vessel profile has a factor. */
  private read(path: string): DataPoint<unknown> | undefined {
    const point = this.store.get(path);
    if (path !== PATHS.navigation.leeway || (point && this.quality.getQuality(point.timestamp) !== 'stale')) return point;
    const attitude = this.store.get<{ roll?: unknown }>(PATHS.navigation.attitude);
    const stw = this.store.get<number>(PATHS.navigation.speedThroughWater);
    if (typeof attitude?.value?.roll !== 'number' || typeof stw?.value !== 'number') return point;
    const value = estimateLeeway(this.vessel.snapshot.leewayFactor, attitude.value.roll, stw.value);
    return value === null ? point : { path, value, source: 'estimate', timestamp: Math.min(attitude.timestamp, stw.timestamp) };
  }

  private sample(readings: ReadonlyMap<string, InstrumentReading>, timestamp: number, units: string): void {
    // Samples are in display units: a trend that mixes knots and km/h would show a jump that never happened.
    if (units !== this.units) this.trends.clear();
    this.units = units;
    for (const [id, { value }] of readings) {
      if (value === null) continue;
      this.trends.set(id, [...(this.trends.get(id) ?? []), { timestamp, value }].slice(-TREND_SAMPLES));
    }
    this.history.set(new Map(this.trends));
  }
}
