import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { EnvironmentApiService, type EnvironmentalLayerDescriptor } from '../../../../data-access/chart/environment-api.service';
import { APP_ENVIRONMENT } from '../../../../core/config/app-environment.token';
import { prefetchMarineResources } from '../../../../data-access/chart/marine-field-cache';
import { ChartSettingsService, type ChartSettings } from '../../../../state/chart/chart-settings.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';

/** Layers whose map rendering depends on the selected forecast time. */
type TimedLayer = 'wind' | 'waves' | 'seaTemperature' | 'currents';

export const activeTimedLayers = (settings: Pick<ChartSettings, 'showWindSpeed' | 'showWaves' | 'showTemperature' | 'showCurrents'>): TimedLayer[] => [
  ...(settings.showWindSpeed ? ['wind' as const] : []),
  ...(settings.showWaves ? ['waves' as const] : []),
  ...(settings.showTemperature ? ['seaTemperature' as const] : []),
  ...(settings.showCurrents ? ['currents' as const] : []),
];

/** One sorted list of every forecast time the active layers offer. */
export const timelineTimes = (layers: EnvironmentalLayerDescriptor[], active: TimedLayer[]): string[] =>
  [...new Set(layers.filter((layer) => active.includes(layer.id as TimedLayer)).flatMap((layer) => layer.validTimes))]
    .sort((a, b) => Date.parse(a) - Date.parse(b));

@Component({
  selector: 'app-environment-timeline',
  standalone: true,
  imports: [DatePipe, TranslatePipe, AppIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './environment-timeline.component.html',
  styleUrls: ['./environment-timeline.component.scss'],
})
export class EnvironmentTimelineComponent {
  private readonly settingsService = inject(ChartSettingsService);
  private readonly api = inject(EnvironmentApiService);
  private readonly environment = inject(APP_ENVIRONMENT);

  private readonly settings = toSignal(this.settingsService.settings$, { initialValue: this.settingsService.snapshot });
  private readonly layers = toSignal(this.api.layers$, { initialValue: [] });
  private playbackTimer: ReturnType<typeof setInterval> | null = null;

  readonly active = computed(() => activeTimedLayers(this.settings()));
  readonly times = computed(() => timelineTimes(this.layers(), this.active()));
  /** Index of the selected time; -1 = now. */
  readonly index = computed(() => this.times().indexOf(this.settings().environmentTime));
  /** The time the map shows, even when it is not one of the active layers' times; null = now. */
  readonly selected = computed(() => {
    const time = this.settings().environmentTime;
    return time === 'latest' ? null : time;
  });
  readonly playing = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  now(): void {
    this.stop();
    this.settingsService.setEnvironmentTime('latest');
  }

  seek(event: Event): void {
    this.stop();
    this.select(Number((event.target as HTMLInputElement).value));
  }

  step(delta: -1 | 1): void {
    const times = this.times();
    if (times.length === 0) return;
    const current = this.index();
    // From "now", step into the forecast at the first time after now.
    const from = current >= 0 ? current : Math.max(0, times.findIndex((time) => Date.parse(time) >= Date.now()) - (delta > 0 ? 1 : 0));
    this.select((from + delta + times.length) % times.length);
  }

  togglePlayback(): void {
    if (this.playbackTimer) {
      this.stop();
      return;
    }
    if (this.times().length < 2) return;
    this.playing.set(true);
    this.playbackTimer = setInterval(() => this.step(1), 1100);
  }

  private select(index: number): void {
    const time = this.times()[index];
    if (!time) return;
    this.settingsService.setEnvironmentTime(time);
    this.prefetchAround(index);
  }

  private stop(): void {
    if (this.playbackTimer) clearInterval(this.playbackTimer);
    this.playbackTimer = null;
    this.playing.set(false);
  }

  /** Warms the cache with the neighbouring frames of the particle fields. */
  private prefetchAround(index: number): void {
    const variables = this.active().filter((id): id is 'wind' | 'waves' | 'currents' => id !== 'seaTemperature');
    const times = this.times();
    const adjacent = [times[index - 1], times[index + 1]].filter((time): time is string => Boolean(time));
    if (variables.length === 0 || adjacent.length === 0) return;
    const base = `${this.environment.chartEngineApiUrl.replace(/\/$/, '')}/api/marine`;
    const [west, south, east, north] = this.settings().weatherBounds;
    void prefetchMarineResources(variables.flatMap((variable) => adjacent.map((time) =>
      `${base}/${variable}?${new URLSearchParams({ west: String(west), south: String(south), east: String(east), north: String(north), time, source: 'auto' })}`)));
  }
}
