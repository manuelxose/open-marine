import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, Output, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EnvironmentApiService, type EnvironmentalLayerDescriptor, type VigoTideDay } from '../../../../data-access/chart/environment-api.service';
import { APP_ENVIRONMENT } from '../../../../core/config/app-environment.token';
import { boundsContain, ChartSettingsService, type EnvironmentalLayerId } from '../../../../state/chart/chart-settings.service';
import { prefetchMarineResources } from '../../../../data-access/chart/marine-field-cache';
import type { ChartSourceOptionVm } from '../../types/chart-vm';
import { GribManagerComponent } from '../grib-manager/grib-manager.component';

@Component({
  selector: 'app-environment-panel',
  standalone: true,
  imports: [CommonModule, GribManagerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './environment-panel.component.html',
  styleUrl: './environment-panel.component.scss',
})
export class EnvironmentPanelComponent {
  @Input() activeMapSource: ChartSourceOptionVm | null = null;
  @Output() readonly dismiss = new EventEmitter<void>();
  @Output() readonly safetyDepthChange = new EventEmitter<number>();
  @Output() readonly requestAreaSelection = new EventEmitter<'viewport' | 'rectangle' | 'polygon'>();
  private readonly api = inject(EnvironmentApiService);
  private readonly environment = inject(APP_ENVIRONMENT);
  private readonly destroyRef = inject(DestroyRef);
  readonly settings = inject(ChartSettingsService);
  readonly layers = signal<EnvironmentalLayerDescriptor[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly tides = signal<VigoTideDay | null>(null);
  readonly tideError = signal<string | null>(null);
  readonly activeLayer = signal<EnvironmentalLayerId | null>(this.detectActiveLayer());
  readonly currentsActive = signal(this.settings.snapshot.showCurrents);
  readonly legendLayer = signal<EnvironmentalLayerId | null>(null);
  readonly safetyLegendOpen = signal(false);
  readonly playing = signal(false);
  private playbackTimer: ReturnType<typeof setInterval> | null = null;
  readonly selectedDescriptor = computed(() => {
    const selected = this.activeLayer() ?? (this.currentsActive() ? 'currents' : null);
    return this.layers().find((layer) => layer.id === selected) ?? null;
  });
  readonly debugVariable = computed<'wind' | 'waves' | 'currents' | null>(() => {
    const selected = this.activeLayer() ?? (this.currentsActive() ? 'currents' : null);
    return selected === 'wind' || selected === 'waves' || selected === 'currents' ? selected : null;
  });

  constructor() {
    this.api.layers$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((layers) => this.layers.set(layers));
    this.api.loading$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((loading) => this.loading.set(loading));
    this.api.error$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((error) => this.error.set(error));
    this.refresh();
    this.destroyRef.onDestroy(() => this.stopPlayback());
  }

  refresh(): void {
    this.api.refresh().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    this.loadTides();
  }

  selectLayer(layer: EnvironmentalLayerId | null): void {
    const descriptor = this.layers().find((candidate) => candidate.id === layer);
    if (descriptor && !this.layerAvailableForArea(descriptor)) return;
    if (layer === 'currents') {
      this.settings.selectEnvironmentalLayer(layer);
      this.currentsActive.set(this.settings.snapshot.showCurrents);
      return;
    }
    if (layer !== null && this.activeLayer() === layer) {
      this.settings.clearThematicEnvironmentalLayer();
      this.activeLayer.set(null);
      this.currentsActive.set(this.settings.snapshot.showCurrents);
      return;
    }
    this.settings.selectEnvironmentalLayer(layer);
    this.activeLayer.set(layer);
    this.currentsActive.set(this.settings.snapshot.showCurrents);
    const selectedDescriptor = descriptor ?? null;
    if (selectedDescriptor?.validTimes[0]) this.settings.setEnvironmentTime(selectedDescriptor.validTimes[0]);
  }

  toggleLegend(layer: EnvironmentalLayerId): void {
    this.legendLayer.update((current) => current === layer ? null : layer);
  }

  toggleSourceGrid(variable: 'wind' | 'waves' | 'currents'): void {
    const active = this.settings.snapshot.showMarineSourceGrid
      && this.settings.snapshot.marineDebugVariable === variable;
    this.settings.setMarineSourceGrid(!active, variable);
  }

  isLayerActive(layer: EnvironmentalLayerId): boolean {
    return layer === 'currents' ? this.currentsActive() : this.activeLayer() === layer;
  }

  setTime(event: Event): void {
    this.settings.setEnvironmentTime((event.target as HTMLSelectElement).value);
    this.prefetchAdjacent();
  }

  togglePlayback(): void {
    if (this.playbackTimer) {
      this.stopPlayback();
      return;
    }
    const times = this.selectedDescriptor()?.validTimes ?? [];
    if (times.length < 2) return;
    this.playing.set(true);
    this.playbackTimer = setInterval(() => this.stepForecast(1), 1100);
    this.prefetchAdjacent();
  }

  stepForecast(delta: -1 | 1): void {
    const times = this.selectedDescriptor()?.validTimes ?? [];
    if (times.length === 0) return;
    const current = Math.max(0, times.indexOf(this.settings.snapshot.environmentTime));
    const next = (current + delta + times.length) % times.length;
    this.settings.setEnvironmentTime(times[next]!);
    this.prefetchAdjacent();
  }

  useVigoArea(): void {
    this.settings.useVigoWeatherZone();
  }

  activateZone(event: Event): void {
    this.settings.activateWeatherZone((event.target as HTMLSelectElement).value);
  }

  renameZone(event: Event): void {
    this.settings.renameWeatherZone(
      this.settings.snapshot.activeWeatherZoneId,
      (event.target as HTMLInputElement).value,
    );
  }

  deleteActiveZone(): void {
    this.settings.deleteWeatherZone(this.settings.snapshot.activeWeatherZoneId);
  }

  activeZoneName(): string {
    return this.settings.snapshot.weatherZones
      .find((zone) => zone.id === this.settings.snapshot.activeWeatherZoneId)?.name ?? '';
  }

  weatherBoundsLabel(): string {
    const [west, south, east, north] = this.settings.snapshot.weatherBounds;
    return `${south.toFixed(2)}–${north.toFixed(2)}° N · ${Math.abs(west).toFixed(2)}–${Math.abs(east).toFixed(2)}° W`;
  }

  setSafetyDepth(event: Event): void {
    this.safetyDepthChange.emit(Number((event.target as HTMLInputElement).value));
  }

  safetyDepthCompatible(): boolean {
    return true;
  }

  safetyDepthCompatibilityText(): string {
    return 'Applied to the independent ENC depth overlay, including above RasterENC. Without an authorised vector ENC index the overlay reports coverage unavailable and does not infer safe water.';
  }

  layerCompatibility(layer: EnvironmentalLayerDescriptor): string {
    if (!this.layerAvailableForArea(layer) && layer.coverage) {
      return 'The saved weather area is outside this provider coverage. Select or draw an area fully inside its coverage.';
    }
    if (layer.compatibilityNote) {
      return layer.compatibilityNote;
    }
    const kinds = layer.compatibleMapKinds?.join(', ') ?? 'raster, vector and bathymetry';
    const zoom = Number.isFinite(layer.minZoom) && Number.isFinite(layer.maxZoom)
      ? ` · zoom ${layer.minZoom}-${layer.maxZoom}`
      : '';
    return `Works on ${kinds} maps${zoom}`;
  }

  layerAvailableForArea(layer: EnvironmentalLayerDescriptor): boolean {
    return layer.available
      && (!layer.coverage || boundsContain(layer.coverage, this.settings.snapshot.weatherBounds));
  }

  private loadTides(): void {
    this.tideError.set(null);
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    this.api.getVigoTides(date).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (day) => this.tides.set(day),
      error: () => this.tideError.set('Official tide service unavailable and no cached prediction exists.'),
    });
  }

  private stopPlayback(): void {
    if (this.playbackTimer) clearInterval(this.playbackTimer);
    this.playbackTimer = null;
    this.playing.set(false);
  }

  private prefetchAdjacent(): void {
    const descriptor = this.selectedDescriptor();
    if (!descriptor || !['wind', 'waves', 'currents'].includes(descriptor.id)) return;
    const times = descriptor.validTimes;
    const current = Math.max(0, times.indexOf(this.settings.snapshot.environmentTime));
    const adjacent = [times[current - 1], times[current + 1]].filter((time): time is string => Boolean(time));
    if (adjacent.length === 0) return;
    const base = `${this.environment.chartEngineApiUrl.replace(/\/$/, '')}/api/marine`;
    const [west, south, east, north] = this.settings.snapshot.weatherBounds;
    const variable = descriptor.id === 'wind' ? 'wind' : descriptor.id;
    const urls = adjacent.map((time) => {
      const params = new URLSearchParams({
        west: String(west),
        south: String(south),
        east: String(east),
        north: String(north),
        time,
        source: 'auto',
      });
      return `${base}/${variable}?${params.toString()}`;
    });
    void prefetchMarineResources(urls);
  }

  private detectActiveLayer(): EnvironmentalLayerId | null {
    const s = this.settings.snapshot;
    if (s.showTemperature) return 'seaTemperature';
    if (s.showAirTemperature) return 'airTemperature';
    if (s.showWindSpeed) return 'wind';
    if (s.showWaves) return 'waves';
    if (s.showPrecipitation) return 'precipitation';
    if (s.showClouds) return 'clouds';
    if (s.showPressure) return 'pressure';
    return null;
  }
}
