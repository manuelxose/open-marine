import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, Output, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, distinctUntilChanged, map, of, switchMap, timer } from 'rxjs';
import { EnvironmentApiService, type EnvironmentalLayerDescriptor, type TideWindow } from '../../../../data-access/chart/environment-api.service';
import { TIDE_CHART_HEIGHT, TIDE_CHART_WIDTH, tideChartView } from './tide-chart';
import { boundsContain, ChartSettingsService, type EnvironmentalLayerId } from '../../../../state/chart/chart-settings.service';
import type { ChartSourceOptionVm } from '../../types/chart-vm';
import { GribManagerComponent } from '../grib-manager/grib-manager.component';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { LanguageService } from '../../../../core/services/language.service';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';

@Component({
  selector: 'app-environment-panel',
  standalone: true,
  imports: [CommonModule, GribManagerComponent, TranslatePipe, AppIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './environment-panel.component.html',
  styleUrl: './environment-panel.component.scss',
})
export class EnvironmentPanelComponent {
  private readonly language = inject(LanguageService);
  @Input() activeMapSource: ChartSourceOptionVm | null = null;
  @Output() readonly safetyDepthChange = new EventEmitter<number>();
  @Output() readonly requestAreaSelection = new EventEmitter<'viewport' | 'rectangle' | 'polygon'>();
  private readonly api = inject(EnvironmentApiService);
  private readonly destroyRef = inject(DestroyRef);
  readonly settings = inject(ChartSettingsService);
  readonly layers = signal<EnvironmentalLayerDescriptor[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly tides = signal<TideWindow | null>(null);
  readonly tideError = signal(false);
  readonly tideChart = computed(() => {
    const window = this.tides();
    return window ? tideChartView(window, Date.now()) : null;
  });
  readonly tideChartWidth = TIDE_CHART_WIDTH;
  readonly tideChartHeight = TIDE_CHART_HEIGHT;
  readonly activeLayer = signal<EnvironmentalLayerId | null>(this.detectActiveLayer());
  readonly currentsActive = signal(this.settings.snapshot.showCurrents);
  readonly legendLayer = signal<EnvironmentalLayerId | null>(null);
  readonly safetyLegendOpen = signal(false);
  readonly selectedDescriptor = computed(() => {
    const selected = this.activeLayer() ?? (this.currentsActive() ? 'currents' : null);
    return this.layers().find((layer) => layer.id === selected) ?? null;
  });
  readonly debugVariable = computed<'wind' | 'waves' | 'currents' | null>(() => {
    const selected = this.activeLayer() ?? (this.currentsActive() ? 'currents' : null);
    return selected === 'wind' || selected === 'waves' || selected === 'currents' ? selected : null;
  });

  constructor() {
    // Bathymetry is a base map (Base maps tab), not an overlay to pick here.
    this.api.layers$.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((layers) => this.layers.set(layers.filter((layer) => layer.id !== 'bathymetry')));
    this.api.loading$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((loading) => this.loading.set(loading));
    this.api.error$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((error) => this.error.set(error));
    // Today (local) at the selected station, refreshed so "now" and the trend stay current.
    this.settings.settings$.pipe(
      map((settings) => settings.tideStationId),
      distinctUntilChanged(),
      switchMap((stationId) => timer(0, 10 * 60_000).pipe(
        switchMap(() => {
          const midnight = new Date();
          midnight.setHours(0, 0, 0, 0);
          return this.api.getTideWindow(stationId, midnight, 24).pipe(catchError(() => of(null)));
        }),
      )),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((window) => {
      this.tides.set(window);
      this.tideError.set(window === null);
    });
    this.refresh();
  }

  refresh(): void {
    this.api.refresh().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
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

  setFollowView(event: Event): void {
    this.settings.setWeatherFollowView((event.target as HTMLInputElement).checked);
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
    const lat = (value: number) => `${Math.abs(value).toFixed(2)}° ${value < 0 ? 'S' : 'N'}`;
    const lon = (value: number) => `${Math.abs(value).toFixed(2)}° ${value < 0 ? 'W' : 'E'}`;
    return `${lat(south)}–${lat(north)} · ${lon(west)}–${lon(east)}`;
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
    const kinds = layer.compatibleMapKinds?.join(', ') ?? this.language.translate('raster, vector and bathymetry');
    const zoom = Number.isFinite(layer.minZoom) && Number.isFinite(layer.maxZoom)
      ? ` · zoom ${layer.minZoom}-${layer.maxZoom}`
      : '';
    return this.language.translate('Works on {kinds} maps', { kinds }) + zoom;
  }

  layerAvailableForArea(layer: EnvironmentalLayerDescriptor): boolean {
    return layer.available
      && (!layer.coverage || boundsContain(layer.coverage, this.settings.snapshot.weatherBounds));
  }

  setShowTideStations(event: Event): void {
    this.settings.setShowTideStations((event.target as HTMLInputElement).checked);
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
