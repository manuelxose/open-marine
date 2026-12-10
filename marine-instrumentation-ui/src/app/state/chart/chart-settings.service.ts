import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject } from 'rxjs';
import {
  DEFAULT_VESSEL_TYPE_COLORS,
  VESSEL_TYPE_KEYS,
  normalizeHexColor,
  type VesselTypeColors,
  type VesselTypeFilter,
} from '../../core/models/chart-vessel-types';
import { LanguageService } from '../../core/services/language.service';

export type AisDisplayAge = '1h' | '24h';
export type TrackDuration = '1d' | '7d' | '90d';
export type WindVectorSource = 'true' | 'apparent';
export type WeatherBounds = [west: number, south: number, east: number, north: number];
export interface WeatherAreaGeometry {
  type: 'Polygon';
  coordinates: number[][][];
}
export interface WeatherZone {
  id: string;
  name: string;
  source: 'preset' | 'viewport' | 'rectangle' | 'polygon';
  geometry: WeatherAreaGeometry;
  bounds: WeatherBounds;
  lastUsedAt: string;
}
export type MarineDebugVariable = 'wind' | 'waves' | 'currents';
export type EnvironmentalLayerId =
  | 'bathymetry'
  | 'seaTemperature'
  | 'airTemperature'
  | 'wind'
  | 'currents'
  | 'waves'
  | 'precipitation'
  | 'clouds'
  | 'pressure';

export interface EncLayerConfig {
  showDepthAreas: boolean;
  showDepthContours: boolean;
  showBuoys: boolean;
  showHazards: boolean;
  showAnchorages: boolean;
  showTSS: boolean;
  showLights: boolean;
}

export type { VesselTypeFilter, VesselTypeColors } from '../../core/models/chart-vessel-types';
export {
  VESSEL_TYPE_KEYS,
  VESSEL_TYPE_LABELS,
  DEFAULT_VESSEL_TYPE_COLORS,
} from '../../core/models/chart-vessel-types';

export interface ChartSettings {
  autoCenter: boolean;
  showTrack: boolean;
  showVector: boolean;
  showTrueWind: boolean;
  showApparentWind: boolean;
  showRangeRings: boolean;
  rangeRingIntervals: number[];
  showOpenSeaMap: boolean;
  showAisTracks: boolean;
  /** S-52 depth contours in metres: shallow ≤ safety ≤ deep, always. */
  shallowContour: number;
  safetyDepth: number;
  deepContour: number;
  encLayers: EncLayerConfig;
  showAisTargets: boolean;
  showAisLabels: boolean;
  showCpaLines: boolean;
  ownVesselIconScale: number;
  aisTargetIconScale: number;
  fixedLocationMode: boolean;
  fixedLocationLat: number | null;
  fixedLocationLon: number | null;
  showHeadingLine: boolean;
  headingLineMinutes: number;
  cogLineMinutes: number;
  showLaylines: boolean;
  laylineAngleDeg: number;
  windTrackMinZoom: number;
  rangeRingsMinZoom: number;
  rangeRingCount: number;
  rangeRingStepNm: number;
  hideMooredTargets: boolean;
  hideAnchoredTargets: boolean;
  aisInactiveAfterMinutes: number;
  aisRemoveAfterMinutes: number;
  windVectorSource: WindVectorSource;
  // AIS Settings
  aisDisplayAge: AisDisplayAge;
  visibleVesselTypes: VesselTypeFilter[];
  vesselTypeColors: VesselTypeColors;
  // Track Settings
  trackDuration: TrackDuration;
  // Weather Overlays
  showTemperature: boolean;
  showAirTemperature: boolean;
  showWindSpeed: boolean;
  showCurrents: boolean;
  showWaves: boolean;
  showPrecipitation: boolean;
  showClouds: boolean;
  showPressure: boolean;
  weatherOpacity: number;
  environmentTime: string;
  weatherBounds: WeatherBounds;
  /** Weather area = the chart view (up to 12° per axis) instead of the active saved zone. */
  weatherFollowView: boolean;
  /** Tide station shown in Weather & sea: `ihm:<id>` or `noaa:<id>`. */
  tideStationId: string;
  showTideStations: boolean;
  weatherZones: WeatherZone[];
  activeWeatherZoneId: string;
  showMarineSourceGrid: boolean;
  marineDebugVariable: MarineDebugVariable;
  enableVesselEnrichment: boolean;
  showSavedTracks: boolean;
}

export const VIGO_ENVIRONMENT_BOUNDS: WeatherBounds = [-9.05, 42.05, -8.4, 42.4];
const MAX_WEATHER_SPAN = 12;

/** The view, shrunk about its centre to at most 12° per axis (the engine's field limit). */
export const clampViewToWeatherBounds = ([west, south, east, north]: readonly number[]): WeatherBounds => {
  const half = (low: number, high: number) => Math.min(high - low, MAX_WEATHER_SPAN) / 2;
  const cx = (west! + east!) / 2;
  const cy = (south! + north!) / 2;
  const hx = half(west!, east!);
  const hy = half(south!, north!);
  return [
    Math.max(-180, cx - hx),
    Math.max(-90, cy - hy),
    Math.min(180, cx + hx),
    Math.min(90, cy + hy),
  ].map((value) => Number(value.toFixed(4))) as WeatherBounds;
};

/** Area the weather layers are fetched for: the view when following it, else the active zone. */
export const weatherAreaGeometry = (settings: Pick<ChartSettings, 'weatherFollowView' | 'weatherBounds' | 'weatherZones' | 'activeWeatherZoneId'>): WeatherAreaGeometry | null =>
  settings.weatherFollowView
    ? polygonFromBounds(settings.weatherBounds)
    : settings.weatherZones.find((zone) => zone.id === settings.activeWeatherZoneId)?.geometry ?? null;
export const boundsContain = (coverage: readonly number[], area: readonly number[]): boolean =>
  coverage.length === 4 &&
  area.length === 4 &&
  area[0]! >= coverage[0]! &&
  area[1]! >= coverage[1]! &&
  area[2]! <= coverage[2]! &&
  area[3]! <= coverage[3]!;
const VIGO_BOUNDS = VIGO_ENVIRONMENT_BOUNDS;
const polygonFromBounds = ([west, south, east, north]: WeatherBounds): WeatherAreaGeometry => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
});
const DEFAULT_VIGO_ZONE: WeatherZone = {
  id: 'vigo',
  name: 'Vigo',
  source: 'preset',
  geometry: polygonFromBounds(VIGO_BOUNDS),
  bounds: [...VIGO_BOUNDS],
  lastUsedAt: '',
};

const DEFAULT_SETTINGS: ChartSettings = {
  autoCenter: true,
  showTrack: true,
  showVector: true,
  showTrueWind: true,
  showApparentWind: true,
  showRangeRings: false,
  rangeRingIntervals: [0.25, 0.5, 1.0],
  showOpenSeaMap: false,
  showAisTracks: true,
  shallowContour: 1.0,
  safetyDepth: 2.0,
  deepContour: 10,
  encLayers: {
    showDepthAreas: true,
    showDepthContours: true,
    showBuoys: true,
    showHazards: true,
    showAnchorages: true,
    showTSS: true,
    showLights: true,
  },
  showAisTargets: true,
  showAisLabels: true,
  showCpaLines: true,
  ownVesselIconScale: 1.15,
  aisTargetIconScale: 0.8,
  fixedLocationMode: false,
  fixedLocationLat: null,
  fixedLocationLon: null,
  showHeadingLine: true,
  headingLineMinutes: 6,
  cogLineMinutes: 10,
  showLaylines: false,
  laylineAngleDeg: 45,
  windTrackMinZoom: 0,
  rangeRingsMinZoom: 8,
  rangeRingCount: 4,
  rangeRingStepNm: 0.25,
  hideMooredTargets: false,
  hideAnchoredTargets: false,
  aisInactiveAfterMinutes: 6,
  aisRemoveAfterMinutes: 9,
  windVectorSource: 'true',
  aisDisplayAge: '24h',
  visibleVesselTypes: [...VESSEL_TYPE_KEYS],
  vesselTypeColors: { ...DEFAULT_VESSEL_TYPE_COLORS },
  trackDuration: '1d',
  showTemperature: false,
  showAirTemperature: false,
  showWindSpeed: false,
  showCurrents: false,
  showWaves: false,
  showPrecipitation: false,
  showClouds: false,
  showPressure: false,
  weatherOpacity: 0.75,
  environmentTime: 'latest',
  weatherBounds: [...VIGO_BOUNDS],
  weatherFollowView: true,
  tideStationId: 'ihm:29',
  showTideStations: false,
  weatherZones: [DEFAULT_VIGO_ZONE],
  activeWeatherZoneId: DEFAULT_VIGO_ZONE.id,
  showMarineSourceGrid: false,
  marineDebugVariable: 'wind',
  enableVesselEnrichment: true,
  showSavedTracks: true,
};

const STORAGE_KEY = 'omi-chart-settings';

@Injectable({
  providedIn: 'root',
})
export class ChartSettingsService {
  private readonly language = inject(LanguageService);
  private platformId = inject(PLATFORM_ID);

  private readonly settingsSubject = new BehaviorSubject<ChartSettings>(DEFAULT_SETTINGS);
  readonly settings$ = this.settingsSubject.asObservable();

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as Partial<ChartSettings>;
          this.settingsSubject.next(this.hydrateSettings(parsed));
        } catch {
          // ignore corrupted storage
        }
      }

      this.settings$.subscribe((settings) => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      });
    }
  }

  get snapshot(): ChartSettings {
    return this.settingsSubject.value;
  }

  toggleAutoCenter(): void {
    this.update({ autoCenter: !this.settingsSubject.value.autoCenter });
  }

  toggleTrack(): void {
    this.update({ showTrack: !this.settingsSubject.value.showTrack });
  }

  toggleVector(): void {
    this.update({ showVector: !this.settingsSubject.value.showVector });
  }

  toggleTrueWind(): void {
    this.update({ showTrueWind: !this.settingsSubject.value.showTrueWind });
  }

  toggleApparentWind(): void {
    this.update({ showApparentWind: !this.settingsSubject.value.showApparentWind });
  }

  enableAutoCenter(): void {
    if (!this.settingsSubject.value.autoCenter) {
      this.update({ autoCenter: true });
    }
  }

  toggleRangeRings(): void {
    const current = this.settingsSubject.value;
    this.update({ showRangeRings: !current.showRangeRings });
  }

  setRangeRingIntervals(intervals: number[]): void {
    this.update({ rangeRingIntervals: intervals });
  }

  setRangeRingCount(count: number): void {
    const normalized = Math.max(1, Math.min(12, Math.round(count)));
    this.update({
      rangeRingCount: normalized,
      rangeRingIntervals: this.buildRangeIntervals(normalized, this.snapshot.rangeRingStepNm),
    });
  }

  setRangeRingStepNm(stepNm: number): void {
    const normalized = this.positiveOr(stepNm, 0.25);
    this.update({
      rangeRingStepNm: normalized,
      rangeRingIntervals: this.buildRangeIntervals(this.snapshot.rangeRingCount, normalized),
    });
  }

  setFixedLocationMode(enabled: boolean): void {
    this.update({ fixedLocationMode: enabled });
  }

  setFixedLocation(lat: number | null, lon: number | null): void {
    const normalizedLat =
      lat !== null && Number.isFinite(lat) ? Math.min(90, Math.max(-90, lat)) : null;
    const normalizedLon =
      lon !== null && Number.isFinite(lon) ? Math.min(180, Math.max(-180, lon)) : null;
    this.update({ fixedLocationLat: normalizedLat, fixedLocationLon: normalizedLon });
  }

  setOwnVesselIconScale(scale: number): void {
    const normalized = this.clampNumber(scale, DEFAULT_SETTINGS.ownVesselIconScale, 0.5, 2.5);
    this.update({ ownVesselIconScale: normalized });
  }

  setAisTargetIconScale(scale: number): void {
    const normalized = this.clampNumber(scale, DEFAULT_SETTINGS.aisTargetIconScale, 0.4, 2.0);
    this.update({ aisTargetIconScale: normalized });
  }

  setShowHeadingLine(show: boolean): void {
    this.update({ showHeadingLine: show });
  }

  setHeadingLineMinutes(minutes: number): void {
    const normalized = this.clampNumber(minutes, DEFAULT_SETTINGS.headingLineMinutes, 1, 120);
    this.update({ headingLineMinutes: normalized });
  }

  setCogLineMinutes(minutes: number): void {
    const normalized = this.clampNumber(minutes, DEFAULT_SETTINGS.cogLineMinutes, 1, 120);
    this.update({ cogLineMinutes: normalized });
  }

  setShowLaylines(show: boolean): void {
    this.update({ showLaylines: show });
  }

  setLaylineAngleDeg(angleDeg: number): void {
    const normalized = this.clampNumber(angleDeg, DEFAULT_SETTINGS.laylineAngleDeg, 10, 80);
    this.update({ laylineAngleDeg: normalized });
  }

  setWindTrackMinZoom(zoom: number): void {
    const normalized = this.clampNumber(zoom, DEFAULT_SETTINGS.windTrackMinZoom, 0, 24);
    this.update({ windTrackMinZoom: normalized });
  }

  setRangeRingsMinZoom(zoom: number): void {
    const normalized = this.clampNumber(zoom, DEFAULT_SETTINGS.rangeRingsMinZoom, 0, 24);
    this.update({ rangeRingsMinZoom: normalized });
  }

  setHideMooredTargets(hide: boolean): void {
    this.update({ hideMooredTargets: hide });
  }

  setHideAnchoredTargets(hide: boolean): void {
    this.update({ hideAnchoredTargets: hide });
  }

  setAisInactiveAfterMinutes(minutes: number): void {
    const normalized = this.clampNumber(minutes, DEFAULT_SETTINGS.aisInactiveAfterMinutes, 1, 120);
    this.update({ aisInactiveAfterMinutes: normalized });
  }

  setAisRemoveAfterMinutes(minutes: number): void {
    const normalized = this.clampNumber(minutes, DEFAULT_SETTINGS.aisRemoveAfterMinutes, 1, 240);
    this.update({ aisRemoveAfterMinutes: normalized });
  }

  setWindVectorSource(source: WindVectorSource): void {
    this.update({ windVectorSource: source });
  }

  toggleOpenSeaMap(): void {
    this.update({ showOpenSeaMap: !this.settingsSubject.value.showOpenSeaMap });
  }

  toggleAisTracks(): void {
    this.update({ showAisTracks: !this.settingsSubject.value.showAisTracks });
  }

  toggleVesselTrails(): void {
    const visible = !(
      this.settingsSubject.value.showAisTracks && this.settingsSubject.value.showTrack
    );
    this.update({ showAisTracks: visible, showTrack: visible });
  }

  toggleSavedTracks(): void {
    this.update({ showSavedTracks: !this.settingsSubject.value.showSavedTracks });
  }

  toggleVesselEnrichment(): void {
    this.update({ enableVesselEnrichment: !this.settingsSubject.value.enableVesselEnrichment });
  }

  setSafetyDepth(depth: number): void {
    this.setDepthContours({ safetyDepth: depth });
  }

  /** Sets one or more contours; the others move so shallow ≤ safety ≤ deep still holds. */
  setDepthContours(partial: Partial<Pick<ChartSettings, 'shallowContour' | 'safetyDepth' | 'deepContour'>>): void {
    const current = this.settingsSubject.value;
    let shallow = this.clampNumber(partial.shallowContour ?? current.shallowContour, DEFAULT_SETTINGS.shallowContour, 0, 20);
    let safety = this.clampNumber(partial.safetyDepth ?? current.safetyDepth, DEFAULT_SETTINGS.safetyDepth, 0.5, 20);
    let deep = this.clampNumber(partial.deepContour ?? current.deepContour, DEFAULT_SETTINGS.deepContour, 1, 50);
    if (partial.shallowContour !== undefined) {
      safety = Math.max(safety, shallow);
      deep = Math.max(deep, safety);
    } else if (partial.deepContour !== undefined) {
      safety = Math.min(safety, deep);
      shallow = Math.min(shallow, safety);
    } else {
      shallow = Math.min(shallow, safety);
      deep = Math.max(deep, safety);
    }
    this.update({ shallowContour: shallow, safetyDepth: safety, deepContour: deep });
  }

  updateEncLayers(partial: Partial<EncLayerConfig>): void {
    this.update({
      encLayers: {
        ...this.settingsSubject.value.encLayers,
        ...partial,
      },
    });
  }

  toggleAisTargets(): void {
    this.update({ showAisTargets: !this.settingsSubject.value.showAisTargets });
  }

  toggleAisLabels(): void {
    this.update({ showAisLabels: !this.settingsSubject.value.showAisLabels });
  }

  toggleCpaLines(): void {
    this.update({ showCpaLines: !this.settingsSubject.value.showCpaLines });
  }

  // AIS Settings
  setAisDisplayAge(age: AisDisplayAge): void {
    this.update({ aisDisplayAge: age });
  }

  toggleVesselType(type: VesselTypeFilter): void {
    const current = this.settingsSubject.value.visibleVesselTypes;
    const next = current.includes(type) ? current.filter((t) => t !== type) : [...current, type];
    this.update({ visibleVesselTypes: next });
  }

  setAllVesselTypes(visible: boolean): void {
    this.update({ visibleVesselTypes: visible ? [...VESSEL_TYPE_KEYS] : [] });
  }

  setVesselTypeColor(type: VesselTypeFilter, color: string): void {
    const current = this.settingsSubject.value.vesselTypeColors[type];
    const fallback = current ?? DEFAULT_VESSEL_TYPE_COLORS[type];
    const normalized = normalizeHexColor(color, fallback);
    if (normalized === current) {
      return;
    }

    this.update({
      vesselTypeColors: {
        ...this.settingsSubject.value.vesselTypeColors,
        [type]: normalized,
      },
    });
  }

  resetVesselTypeColors(): void {
    this.update({ vesselTypeColors: { ...DEFAULT_VESSEL_TYPE_COLORS } });
  }

  // Track Settings
  setTrackDuration(duration: TrackDuration): void {
    this.update({ trackDuration: duration });
  }

  // Weather Overlays
  toggleTemperature(): void {
    this.toggleThematicEnvironmentalLayer(
      'seaTemperature',
      this.settingsSubject.value.showTemperature,
    );
  }

  toggleAirTemperature(): void {
    this.toggleThematicEnvironmentalLayer(
      'airTemperature',
      this.settingsSubject.value.showAirTemperature,
    );
  }

  toggleWindSpeed(): void {
    this.toggleThematicEnvironmentalLayer('wind', this.settingsSubject.value.showWindSpeed);
  }

  toggleCurrents(): void {
    this.update({ showCurrents: !this.settingsSubject.value.showCurrents });
  }

  toggleWaves(): void {
    this.toggleThematicEnvironmentalLayer('waves', this.settingsSubject.value.showWaves);
  }

  togglePrecipitation(): void {
    this.toggleThematicEnvironmentalLayer(
      'precipitation',
      this.settingsSubject.value.showPrecipitation,
    );
  }

  toggleClouds(): void {
    this.toggleThematicEnvironmentalLayer('clouds', this.settingsSubject.value.showClouds);
  }

  togglePressure(): void {
    this.toggleThematicEnvironmentalLayer('pressure', this.settingsSubject.value.showPressure);
  }

  selectEnvironmentalLayer(layer: EnvironmentalLayerId | null): void {
    if (layer === 'currents') {
      this.update({ showCurrents: !this.settingsSubject.value.showCurrents });
      return;
    }
    this.update({
      showTemperature: layer === 'seaTemperature',
      showAirTemperature: layer === 'airTemperature',
      showWindSpeed: layer === 'wind',
      showCurrents: layer === null ? false : this.settingsSubject.value.showCurrents,
      showWaves: layer === 'waves',
      showPrecipitation: layer === 'precipitation',
      showClouds: layer === 'clouds',
      showPressure: layer === 'pressure',
    });
  }

  clearThematicEnvironmentalLayer(): void {
    this.update({
      showTemperature: false,
      showAirTemperature: false,
      showWindSpeed: false,
      showWaves: false,
      showPrecipitation: false,
      showClouds: false,
      showPressure: false,
    });
  }

  private toggleThematicEnvironmentalLayer(
    layer: Exclude<EnvironmentalLayerId, 'currents'>,
    active: boolean,
  ): void {
    if (active) {
      this.clearThematicEnvironmentalLayer();
      return;
    }
    this.selectEnvironmentalLayer(layer);
  }

  setTideStation(id: string): void {
    if (/^(ihm|noaa):[A-Za-z0-9]{1,12}$/.test(id)) this.update({ tideStationId: id });
  }

  setShowTideStations(show: boolean): void {
    this.update({ showTideStations: show });
  }

  setEnvironmentTime(time: string): void {
    this.update({ environmentTime: time || 'latest' });
  }

  /** Chart view changed: the weather area follows it when that mode is on. Saved zones are untouched. */
  followViewBounds(view: readonly number[]): void {
    if (!this.settingsSubject.value.weatherFollowView) return;
    const bounds = clampViewToWeatherBounds(view);
    if (!this.validWeatherBounds(bounds)) return;
    if (bounds.every((value, index) => value === this.settingsSubject.value.weatherBounds[index])) return;
    this.update({ weatherBounds: bounds });
  }

  setWeatherFollowView(follow: boolean): void {
    const current = this.settingsSubject.value;
    const zone = current.weatherZones.find((candidate) => candidate.id === current.activeWeatherZoneId);
    this.update(follow || !zone
      ? { weatherFollowView: follow }
      : { weatherFollowView: false, weatherBounds: zone.bounds });
  }

  setWeatherBounds(bounds: WeatherBounds): void {
    if (!this.validWeatherBounds(bounds)) return;
    const normalized = this.normalizeWeatherBounds(bounds);
    const current = this.settingsSubject.value;
    const weatherZones = current.weatherZones.map((zone) =>
      zone.id === current.activeWeatherZoneId
        ? {
            ...zone,
            bounds: normalized,
            geometry: polygonFromBounds(normalized),
            lastUsedAt: new Date().toISOString(),
          }
        : zone,
    );
    this.update({ weatherBounds: normalized, weatherZones });
  }

  saveWeatherZone(
    name: string,
    source: Exclude<WeatherZone['source'], 'preset'>,
    geometry: WeatherAreaGeometry,
  ): void {
    const bounds = this.boundsFromWeatherGeometry(geometry);
    if (!bounds || !this.validWeatherBounds(bounds)) return;
    const id = `weather-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const zone: WeatherZone = {
      id,
      name: name.trim() || this.language.translate('Zone {n}', { n: this.settingsSubject.value.weatherZones.length + 1 }),
      source,
      geometry: this.normalizeWeatherGeometry(geometry),
      bounds: this.normalizeWeatherBounds(bounds),
      lastUsedAt: new Date().toISOString(),
    };
    this.update({
      weatherBounds: zone.bounds,
      weatherFollowView: false,
      weatherZones: [...this.settingsSubject.value.weatherZones, zone],
      activeWeatherZoneId: id,
    });
  }

  activateWeatherZone(id: string): void {
    const current = this.settingsSubject.value;
    const selected = current.weatherZones.find((zone) => zone.id === id);
    if (!selected) return;
    const now = new Date().toISOString();
    this.update({
      activeWeatherZoneId: id,
      weatherBounds: selected.bounds,
      weatherFollowView: false,
      weatherZones: current.weatherZones.map((zone) =>
        zone.id === id ? { ...zone, lastUsedAt: now } : zone,
      ),
    });
  }

  useVigoWeatherZone(): void {
    const existing = this.settingsSubject.value.weatherZones.find(
      (zone) => zone.id === DEFAULT_VIGO_ZONE.id,
    );
    if (existing) {
      this.activateWeatherZone(existing.id);
      return;
    }
    const zone = {
      ...DEFAULT_VIGO_ZONE,
      bounds: [...VIGO_BOUNDS] as WeatherBounds,
      geometry: polygonFromBounds(VIGO_BOUNDS),
      lastUsedAt: new Date().toISOString(),
    };
    this.update({
      weatherZones: [...this.settingsSubject.value.weatherZones, zone],
      activeWeatherZoneId: zone.id,
      weatherBounds: zone.bounds,
      weatherFollowView: false,
    });
  }

  renameWeatherZone(id: string, name: string): void {
    const normalized = name.trim().slice(0, 60);
    if (!normalized) return;
    this.update({
      weatherZones: this.settingsSubject.value.weatherZones.map((zone) =>
        zone.id === id ? { ...zone, name: normalized } : zone,
      ),
    });
  }

  deleteWeatherZone(id: string): void {
    const current = this.settingsSubject.value;
    if (current.weatherZones.length <= 1) return;
    const weatherZones = current.weatherZones.filter((zone) => zone.id !== id);
    const active =
      id === current.activeWeatherZoneId
        ? weatherZones.reduce((latest, zone) =>
            zone.lastUsedAt > latest.lastUsedAt ? zone : latest,
          )
        : weatherZones.find((zone) => zone.id === current.activeWeatherZoneId);
    if (!active) return;
    this.update(current.weatherFollowView
      ? { weatherZones, activeWeatherZoneId: active.id }
      : { weatherZones, activeWeatherZoneId: active.id, weatherBounds: active.bounds });
  }

  setWeatherOpacity(opacity: number): void {
    const clamped = Math.max(0, Math.min(1, opacity));
    this.update({ weatherOpacity: clamped });
  }

  setMarineSourceGrid(show: boolean, variable: MarineDebugVariable): void {
    this.update({ showMarineSourceGrid: show, marineDebugVariable: variable });
  }

  update(partial: Partial<ChartSettings>): void {
    this.settingsSubject.next({ ...this.settingsSubject.value, ...partial });
  }

  private hydrateSettings(saved: Partial<ChartSettings>): ChartSettings {
    const visibleVesselTypes = Array.isArray(saved.visibleVesselTypes)
      ? saved.visibleVesselTypes.filter((type): type is VesselTypeFilter =>
          this.isVesselTypeFilter(type),
        )
      : [...DEFAULT_SETTINGS.visibleVesselTypes];

    const vesselTypeColors = this.hydrateVesselTypeColors(saved.vesselTypeColors);

    const normalized = {
      ...DEFAULT_SETTINGS,
      ...saved,
      visibleVesselTypes,
      vesselTypeColors,
    };

    const rangeRingCount = this.coerceInteger(
      saved.rangeRingCount,
      DEFAULT_SETTINGS.rangeRingCount,
      1,
      12,
    );
    const rangeRingStepNm = this.positiveOr(
      typeof saved.rangeRingStepNm === 'number'
        ? saved.rangeRingStepNm
        : DEFAULT_SETTINGS.rangeRingStepNm,
      DEFAULT_SETTINGS.rangeRingStepNm,
    );
    normalized.rangeRingCount = rangeRingCount;
    normalized.rangeRingStepNm = rangeRingStepNm;
    normalized.rangeRingIntervals = this.buildRangeIntervals(rangeRingCount, rangeRingStepNm);
    normalized.weatherOpacity = this.clampNumber(
      saved.weatherOpacity,
      DEFAULT_SETTINGS.weatherOpacity,
      0,
      1,
    );
    normalized.environmentTime =
      typeof saved.environmentTime === 'string' && saved.environmentTime.length > 0
        ? saved.environmentTime
        : DEFAULT_SETTINGS.environmentTime;
    normalized.weatherBounds = this.validWeatherBounds(saved.weatherBounds)
      ? (saved.weatherBounds.map((value) => Number(value.toFixed(4))) as WeatherBounds)
      : [...DEFAULT_SETTINGS.weatherBounds];
    normalized.weatherZones = this.hydrateWeatherZones(
      saved.weatherZones,
      normalized.weatherBounds,
    );
    normalized.activeWeatherZoneId = normalized.weatherZones.some(
      (zone) => zone.id === saved.activeWeatherZoneId,
    )
      ? saved.activeWeatherZoneId!
      : normalized.weatherZones[0]!.id;
    normalized.weatherFollowView = typeof saved.weatherFollowView === 'boolean'
      ? saved.weatherFollowView
      : DEFAULT_SETTINGS.weatherFollowView;
    normalized.tideStationId = typeof saved.tideStationId === 'string' && /^(ihm|noaa):[A-Za-z0-9]{1,12}$/.test(saved.tideStationId)
      ? saved.tideStationId
      : DEFAULT_SETTINGS.tideStationId;
    normalized.showTideStations = saved.showTideStations === true;
    // Following the view keeps the last view until the map reports a new one.
    if (!normalized.weatherFollowView) {
      normalized.weatherBounds = normalized.weatherZones.find(
        (zone) => zone.id === normalized.activeWeatherZoneId,
      )!.bounds;
    }
    normalized.ownVesselIconScale = this.clampNumber(
      saved.ownVesselIconScale,
      DEFAULT_SETTINGS.ownVesselIconScale,
      0.5,
      2.5,
    );
    normalized.aisTargetIconScale = this.clampNumber(
      saved.aisTargetIconScale,
      DEFAULT_SETTINGS.aisTargetIconScale,
      0.4,
      2.0,
    );
    normalized.headingLineMinutes = this.clampNumber(
      saved.headingLineMinutes,
      DEFAULT_SETTINGS.headingLineMinutes,
      1,
      120,
    );
    normalized.cogLineMinutes = this.clampNumber(
      saved.cogLineMinutes,
      DEFAULT_SETTINGS.cogLineMinutes,
      1,
      120,
    );
    normalized.laylineAngleDeg = this.clampNumber(
      saved.laylineAngleDeg,
      DEFAULT_SETTINGS.laylineAngleDeg,
      10,
      80,
    );
    normalized.windTrackMinZoom = this.clampNumber(
      saved.windTrackMinZoom,
      DEFAULT_SETTINGS.windTrackMinZoom,
      0,
      24,
    );
    normalized.rangeRingsMinZoom = this.clampNumber(
      saved.rangeRingsMinZoom,
      DEFAULT_SETTINGS.rangeRingsMinZoom,
      0,
      24,
    );
    normalized.aisInactiveAfterMinutes = this.clampNumber(
      saved.aisInactiveAfterMinutes,
      DEFAULT_SETTINGS.aisInactiveAfterMinutes,
      1,
      120,
    );
    normalized.aisRemoveAfterMinutes = this.clampNumber(
      saved.aisRemoveAfterMinutes,
      DEFAULT_SETTINGS.aisRemoveAfterMinutes,
      1,
      240,
    );
    normalized.fixedLocationLat = this.toNullableClamped(saved.fixedLocationLat, -90, 90);
    normalized.fixedLocationLon = this.toNullableClamped(saved.fixedLocationLon, -180, 180);
    normalized.windVectorSource =
      saved.windVectorSource === 'apparent' || saved.windVectorSource === 'true'
        ? saved.windVectorSource
        : DEFAULT_SETTINGS.windVectorSource;
    normalized.showTrueWind = this.toBoolean(saved.showTrueWind, DEFAULT_SETTINGS.showTrueWind);
    normalized.showApparentWind = this.toBoolean(
      saved.showApparentWind,
      DEFAULT_SETTINGS.showApparentWind,
    );
    normalized.showHeadingLine = this.toBoolean(
      saved.showHeadingLine,
      DEFAULT_SETTINGS.showHeadingLine,
    );
    normalized.showLaylines = this.toBoolean(saved.showLaylines, DEFAULT_SETTINGS.showLaylines);
    normalized.showAisTracks = this.toBoolean(saved.showAisTracks, DEFAULT_SETTINGS.showAisTracks);
    normalized.safetyDepth = this.clampNumber(
      saved.safetyDepth,
      DEFAULT_SETTINGS.safetyDepth,
      0.5,
      20,
    );
    normalized.shallowContour = Math.min(
      normalized.safetyDepth,
      this.clampNumber(saved.shallowContour, DEFAULT_SETTINGS.shallowContour, 0, 20),
    );
    normalized.deepContour = Math.max(
      normalized.safetyDepth,
      this.clampNumber(saved.deepContour, DEFAULT_SETTINGS.deepContour, 1, 50),
    );
    normalized.encLayers = this.hydrateEncLayers(saved.encLayers);
    normalized.hideMooredTargets = this.toBoolean(
      saved.hideMooredTargets,
      DEFAULT_SETTINGS.hideMooredTargets,
    );
    normalized.hideAnchoredTargets = this.toBoolean(
      saved.hideAnchoredTargets,
      DEFAULT_SETTINGS.hideAnchoredTargets,
    );
    normalized.fixedLocationMode = this.toBoolean(
      saved.fixedLocationMode,
      DEFAULT_SETTINGS.fixedLocationMode,
    );
    normalized.enableVesselEnrichment = this.toBoolean(
      saved.enableVesselEnrichment,
      DEFAULT_SETTINGS.enableVesselEnrichment,
    );
    normalized.showSavedTracks = this.toBoolean(
      saved.showSavedTracks,
      DEFAULT_SETTINGS.showSavedTracks,
    );
    normalized.showMarineSourceGrid = this.toBoolean(
      saved.showMarineSourceGrid,
      DEFAULT_SETTINGS.showMarineSourceGrid,
    );
    normalized.marineDebugVariable =
      saved.marineDebugVariable === 'waves' || saved.marineDebugVariable === 'currents'
        ? saved.marineDebugVariable
        : 'wind';

    // Older settings could have several raster layers enabled. Keep exactly one
    // thematic layer so chart soundings and hazards remain readable.
    const selectedLayer: EnvironmentalLayerId | null = saved.showTemperature
      ? 'seaTemperature'
      : saved.showAirTemperature
        ? 'airTemperature'
        : saved.showWindSpeed
          ? 'wind'
          : saved.showWaves
            ? 'waves'
            : saved.showPrecipitation
              ? 'precipitation'
              : saved.showClouds
                ? 'clouds'
                : saved.showPressure
                  ? 'pressure'
                  : null;
    Object.assign(normalized, this.environmentVisibility(selectedLayer));
    normalized.showCurrents = this.toBoolean(saved.showCurrents, false);

    return normalized;
  }

  private environmentVisibility(
    layer: EnvironmentalLayerId | null,
  ): Pick<
    ChartSettings,
    | 'showTemperature'
    | 'showAirTemperature'
    | 'showWindSpeed'
    | 'showCurrents'
    | 'showWaves'
    | 'showPrecipitation'
    | 'showClouds'
    | 'showPressure'
  > {
    return {
      showTemperature: layer === 'seaTemperature',
      showAirTemperature: layer === 'airTemperature',
      showWindSpeed: layer === 'wind',
      showCurrents: false,
      showWaves: layer === 'waves',
      showPrecipitation: layer === 'precipitation',
      showClouds: layer === 'clouds',
      showPressure: layer === 'pressure',
    };
  }

  private validWeatherBounds(value: unknown): value is WeatherBounds {
    if (!Array.isArray(value) || value.length !== 4 || !value.every(Number.isFinite)) return false;
    const [west, south, east, north] = value;
    return (
      west >= -180 &&
      east <= 180 &&
      south >= -90 &&
      north <= 90 &&
      west < east &&
      south < north &&
      east - west <= 12 &&
      north - south <= 12
    );
  }

  private hydrateWeatherZones(value: unknown, legacyBounds: WeatherBounds): WeatherZone[] {
    if (!Array.isArray(value)) {
      return [
        {
          id: 'default-weather-area',
          name: 'Saved area',
          source: 'rectangle',
          geometry: polygonFromBounds(legacyBounds),
          bounds: legacyBounds,
          lastUsedAt: '',
        },
      ];
    }
    const zones = value.flatMap((candidate): WeatherZone[] => {
      if (!candidate || typeof candidate !== 'object') return [];
      const zone = candidate as Partial<WeatherZone>;
      const bounds = this.validWeatherBounds(zone.bounds)
        ? this.normalizeWeatherBounds(zone.bounds)
        : null;
      const geometry = this.validWeatherGeometry(zone.geometry)
        ? this.normalizeWeatherGeometry(zone.geometry)
        : bounds
          ? polygonFromBounds(bounds)
          : null;
      if (!bounds || !geometry || typeof zone.id !== 'string' || typeof zone.name !== 'string')
        return [];
      const source =
        zone.source === 'viewport' || zone.source === 'polygon' || zone.source === 'preset'
          ? zone.source
          : 'rectangle';
      return [
        {
          id: zone.id,
          name: zone.name.trim().slice(0, 60) || 'Weather area',
          source,
          geometry,
          bounds,
          lastUsedAt: typeof zone.lastUsedAt === 'string' ? zone.lastUsedAt : '',
        },
      ];
    });
    return zones.length > 0
      ? zones
      : [
          {
            ...DEFAULT_VIGO_ZONE,
            bounds: [...VIGO_BOUNDS],
            geometry: polygonFromBounds(VIGO_BOUNDS),
          },
        ];
  }

  private validWeatherGeometry(value: unknown): value is WeatherAreaGeometry {
    if (!value || typeof value !== 'object') return false;
    const geometry = value as Partial<WeatherAreaGeometry>;
    return (
      geometry.type === 'Polygon' &&
      Array.isArray(geometry.coordinates) &&
      geometry.coordinates.length > 0 &&
      geometry.coordinates.every(
        (ring) =>
          Array.isArray(ring) &&
          ring.length >= 4 &&
          ring.every(
            (point) =>
              Array.isArray(point) &&
              point.length >= 2 &&
              Number.isFinite(point[0]) &&
              Number.isFinite(point[1]),
          ),
      )
    );
  }

  private normalizeWeatherGeometry(geometry: WeatherAreaGeometry): WeatherAreaGeometry {
    return {
      type: 'Polygon',
      coordinates: geometry.coordinates.map((ring) =>
        ring.map(([longitude, latitude]) => [
          Number(longitude!.toFixed(5)),
          Number(latitude!.toFixed(5)),
        ]),
      ),
    };
  }

  private boundsFromWeatherGeometry(geometry: WeatherAreaGeometry): WeatherBounds | null {
    if (!this.validWeatherGeometry(geometry)) return null;
    const points = geometry.coordinates.flat();
    const longitude = points.map((point) => point[0]!);
    const latitude = points.map((point) => point[1]!);
    return [
      Math.min(...longitude),
      Math.min(...latitude),
      Math.max(...longitude),
      Math.max(...latitude),
    ];
  }

  private normalizeWeatherBounds(bounds: WeatherBounds): WeatherBounds {
    return bounds.map((value) => Number(value.toFixed(4))) as WeatherBounds;
  }

  private hydrateVesselTypeColors(
    savedColors: Partial<Record<VesselTypeFilter, unknown>> | undefined,
  ): VesselTypeColors {
    const next: VesselTypeColors = { ...DEFAULT_VESSEL_TYPE_COLORS };
    if (!savedColors || typeof savedColors !== 'object') {
      return next;
    }

    for (const key of VESSEL_TYPE_KEYS) {
      const candidate = savedColors[key];
      next[key] = normalizeHexColor(candidate, DEFAULT_VESSEL_TYPE_COLORS[key]);
    }
    return next;
  }

  private hydrateEncLayers(
    saved: Partial<Record<keyof EncLayerConfig, unknown>> | undefined,
  ): EncLayerConfig {
    const defaults = DEFAULT_SETTINGS.encLayers;
    if (!saved || typeof saved !== 'object') {
      return { ...defaults };
    }

    return {
      showDepthAreas: this.toBoolean(saved.showDepthAreas, defaults.showDepthAreas),
      showDepthContours: this.toBoolean(saved.showDepthContours, defaults.showDepthContours),
      showBuoys: this.toBoolean(saved.showBuoys, defaults.showBuoys),
      showHazards: this.toBoolean(saved.showHazards, defaults.showHazards),
      showAnchorages: this.toBoolean(saved.showAnchorages, defaults.showAnchorages),
      showTSS: this.toBoolean(saved.showTSS, defaults.showTSS),
      showLights: this.toBoolean(saved.showLights, defaults.showLights),
    };
  }

  private isVesselTypeFilter(value: unknown): value is VesselTypeFilter {
    return typeof value === 'string' && VESSEL_TYPE_KEYS.includes(value as VesselTypeFilter);
  }

  private buildRangeIntervals(count: number, stepNm: number): number[] {
    const safeCount = Math.max(1, Math.min(12, Math.round(count)));
    const safeStep = this.positiveOr(stepNm, 0.25);
    return Array.from({ length: safeCount }, (_, index) =>
      Number(((index + 1) * safeStep).toFixed(3)),
    );
  }

  private clampNumber(value: unknown, fallback: number, min: number, max: number): number {
    const numeric = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    return Math.min(max, Math.max(min, numeric));
  }

  private toNullableClamped(value: unknown, min: number, max: number): number | null {
    if (value === null || value === undefined) {
      return null;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return null;
    }
    return Math.min(max, Math.max(min, value));
  }

  private coerceInteger(value: unknown, fallback: number, min: number, max: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return fallback;
    }
    return Math.max(min, Math.min(max, Math.round(value)));
  }

  private positiveOr(value: number, fallback: number): number {
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }

  private toBoolean(value: unknown, fallback: boolean): boolean {
    return typeof value === 'boolean' ? value : fallback;
  }
}
