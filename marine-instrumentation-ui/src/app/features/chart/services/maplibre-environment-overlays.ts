import * as maplibregl from 'maplibre-gl';
import { EnvironmentParticleLayer, type ParticleKind, type WaveShade } from './environment-particle-layer';
import { windBarbIconId } from './maplibre-layer-ids';
import { environmentPopupDetails, type EnvironmentPopupKind } from './environment-popup';
import type { LanguageService } from '../../../core/services/language.service';
import { orderEnvironmentLayers } from './maplibre-helpers';

// MapLibre paint cannot read CSS tokens: one cool → warm ramp shared by the speed and height fills.
const RAMP = { cold: '#1e3a8a', deep: '#0e7490', cool: '#38bdf8', mid: '#facc15', warm: '#f97316', hot: '#ef4444' } as const;
// Value labels over the fills. Mirrors --gb-text-value and --gb-bg-canvas.
const LABEL = { color: '#e0f2fe', halo: '#07111f' } as const;
const SEA_TEMPERATURE_STOPS = [10, RAMP.cold, 14, RAMP.deep, 18, RAMP.cool, 21, RAMP.mid, 24, RAMP.hot];

/** Value → colour stops and label format of the atmospheric cell layers (Open-Meteo, no key). */
const VALUE_RAMPS: Record<string, { stops: Array<number | string>; unit: string; digits: number }> = {
  airTemperature: { stops: [-5, RAMP.cold, 5, RAMP.deep, 14, RAMP.cool, 22, RAMP.mid, 30, RAMP.warm, 38, RAMP.hot], unit: '°', digits: 0 },
  // Dry cells stay clear, so rain stands out instead of tinting the whole chart.
  precipitation: { stops: [0, 'rgba(56, 189, 248, 0)', 0.2, RAMP.cool, 2, '#2563eb', 6, RAMP.mid, 15, RAMP.hot], unit: ' mm', digits: 1 },
  clouds: { stops: [0, 'rgba(226, 232, 240, 0)', 40, '#cbd5e1', 100, '#64748b'], unit: '%', digits: 0 },
  pressure: { stops: [980, '#7c3aed', 1000, RAMP.deep, 1013, RAMP.cool, 1025, RAMP.mid, 1040, RAMP.warm], unit: '', digits: 0 },
};

const WAVE_SHADE_SOURCE_ID = 'environment-waves-shade';
const WAVE_SHADE_LAYER_ID = 'environment-waves-shade-layer';
const WAVE_SHADE_OPACITY = 0.42;

/** What the overlay manager needs from the engine that owns the map. */
export interface EnvironmentOverlayHost {
  language: Pick<LanguageService, 'translate' | 'getCurrentLanguage'>;
  map(): maplibregl.Map | null;
  styleGeneration(): number;
  canMutateStyle(generation?: number): boolean;
  requestFrame(callback: FrameRequestCallback): number;
  cancelFrame(handle: number): void;
}

/** Weather rasters, environment vector layers, particle layers and their popup. */
export class MapLibreEnvironmentOverlays {
  constructor(private readonly host: EnvironmentOverlayHost) {}

  private readonly weatherLayers = new Map<string, { tileUrl: string | null; visible: boolean }>();
  private weatherOpacity = 0.6;
  private readonly environmentVectors = new Map<string, { dataUrl: string | null; visible: boolean }>();
  private readonly environmentParticles = new Map<
    ParticleKind,
    { fieldUrl: string | null; maskUrl: string | null; visible: boolean; zonePolygon: number[][][] | null }
  >();
  private readonly activeParticleLayers = new Map<ParticleKind, EnvironmentParticleLayer>();
  private weatherApplyFrame: number | null = null;
  private environmentApplyFrame: number | null = null;
  private particleApplyFrame: number | null = null;
  private environmentPopup: maplibregl.Popup | null = null;

  /** Layer ids a click may hit, for feature queries. */
  interactiveLayerIds(): string[] {
    return [...this.environmentVectors.keys()].flatMap((id) => [
      `environment-${id}-layer-direction`,
      `environment-${id}-layer-values`,
      `environment-${id}-layer-samples`,
      `environment-${id}-layer`,
    ]);
  }

  /** Drops queued frames and live particle layers; called on style change and destroy. */
  cancelPending(): void {
    if (this.weatherApplyFrame !== null) this.host.cancelFrame(this.weatherApplyFrame);
    if (this.environmentApplyFrame !== null) this.host.cancelFrame(this.environmentApplyFrame);
    if (this.particleApplyFrame !== null) this.host.cancelFrame(this.particleApplyFrame);
    this.weatherApplyFrame = null;
    this.environmentApplyFrame = null;
    this.particleApplyFrame = null;
    this.activeParticleLayers.clear();
  }

  dispose(): void {
    this.cancelPending();
    this.environmentPopup?.remove();
    this.environmentPopup = null;
  }

  /**
   * Show/hide a weather raster overlay (e.g. OpenWeatherMap temperature/wind),
   * served through the chart-engine tile proxy. Re-applied on every style load.
   */
  setWeatherLayer(id: string, tileUrlTemplate: string | null, visible: boolean, opacity?: number): void {
    if (opacity !== undefined) {
      this.weatherOpacity = opacity;
    }
    const existing = this.weatherLayers.get(id);
    this.weatherLayers.set(id, { tileUrl: tileUrlTemplate, visible });
    if (!existing || existing.tileUrl !== tileUrlTemplate || existing.visible !== visible) {
      this.scheduleWeatherOverlays();
    }
  }

  /** Update the opacity of all visible weather overlays. */
  setWeatherOpacity(opacity: number): void {
    this.weatherOpacity = opacity;
    const map = this.host.map();
    if (!map || !this.host.canMutateStyle()) return;
    for (const id of this.weatherLayers.keys()) {
      const layerId = `weather-${id}-layer`;
      if (map.getLayer(layerId)) {
        map.setPaintProperty(layerId, 'raster-opacity', opacity);
      }
    }
    for (const id of this.environmentVectors.keys()) {
      const layerId = `environment-${id}-layer`;
      if (!map.getLayer(layerId)) continue;
      if (id === 'sourceGrid') {
        map.setPaintProperty(layerId, 'circle-opacity', opacity);
        continue;
      }
      if (id === 'marineMask') {
        map.setPaintProperty(layerId, 'line-opacity', opacity * 0.75);
        continue;
      }
      if (id === 'encDepth') {
        map.setPaintProperty(layerId, 'fill-opacity', [
          'case',
          ['==', ['get', 'unsafe'], true], opacity * 0.42,
          opacity * 0.2,
        ]);
        const contourLayerId = `${layerId}-direction`;
        if (map.getLayer(contourLayerId)) {
          map.setPaintProperty(contourLayerId, 'line-opacity', opacity * 0.86);
        }
        const soundingLayerId = `${layerId}-values`;
        if (map.getLayer(soundingLayerId)) {
          map.setPaintProperty(soundingLayerId, 'text-opacity', opacity);
        }
        const hazardLayerId = `${layerId}-samples`;
        if (map.getLayer(hazardLayerId)) {
          map.setPaintProperty(hazardLayerId, 'circle-opacity', opacity * 0.82);
        }
        continue;
      }
      if (id === 'wind') {
        map.setPaintProperty(layerId, 'icon-opacity', opacity);
        if (map.getLayer(`${layerId}-samples`)) map.setPaintProperty(`${layerId}-samples`, 'fill-opacity', opacity * 0.5);
        continue;
      }
      // Wave cells stay invisible: they are only the click target, the tint is drawn smooth underneath.
      const fillOpacity = id === 'currents'
        ? opacity * 0.48
        : id === 'waves'
          ? 0
          : opacity * 0.64;
      map.setPaintProperty(layerId, 'fill-opacity', fillOpacity);
      const directionLayerId = `${layerId}-direction`;
      if (map.getLayer(directionLayerId)) {
        map.setPaintProperty(directionLayerId, id === 'waves' ? 'text-opacity' : 'line-opacity', opacity);
      }
      const samplesLayerId = `${layerId}-samples`;
      if (map.getLayer(samplesLayerId)) {
        map.setPaintProperty(samplesLayerId, 'circle-opacity', opacity * 0.72);
      }
      if (VALUE_RAMPS[id] && map.getLayer(`${layerId}-values`)) {
        map.setPaintProperty(`${layerId}-values`, 'text-opacity', opacity);
      }
    }
    if (map.getLayer(WAVE_SHADE_LAYER_ID)) map.setPaintProperty(WAVE_SHADE_LAYER_ID, 'raster-opacity', opacity * WAVE_SHADE_OPACITY);
    for (const layer of this.activeParticleLayers.values()) {
      layer.setOpacity(opacity);
    }
  }

  setEnvironmentVector(id: string, dataUrl: string | null, visible: boolean): void {
    const existing = this.environmentVectors.get(id);
    this.environmentVectors.set(id, { dataUrl, visible });
    if (!existing || existing.dataUrl !== dataUrl || existing.visible !== visible) {
      this.scheduleEnvironmentVectors();
    }
  }

  setEnvironmentParticles(
    kind: ParticleKind,
    fieldUrl: string | null,
    maskUrl: string | null,
    visible: boolean,
    zonePolygon: number[][][] | null = null,
  ): void {
    const existing = this.environmentParticles.get(kind);
    const polygonChanged = JSON.stringify(existing?.zonePolygon) !== JSON.stringify(zonePolygon);
    this.environmentParticles.set(kind, { fieldUrl, maskUrl, visible, zonePolygon });
    if (!existing
      || existing.fieldUrl !== fieldUrl
      || existing.maskUrl !== maskUrl
      || existing.visible !== visible
      || polygonChanged) {
      this.scheduleEnvironmentParticles();
    }
  }

  getEnvironmentParticleMetrics(): Record<string, ReturnType<EnvironmentParticleLayer['getMetrics']>> {
    return Object.fromEntries(
      [...this.activeParticleLayers].map(([kind, layer]) => [kind, layer.getMetrics()]),
    );
  }

  private scheduleWeatherOverlays(): void {
    if (this.weatherApplyFrame !== null) return;
    const generation = this.host.styleGeneration();
    this.weatherApplyFrame = this.host.requestFrame(() => {
      this.weatherApplyFrame = null;
      if (this.host.canMutateStyle(generation)) this.applyWeatherOverlays(generation);
    });
  }

  private scheduleEnvironmentVectors(): void {
    if (this.environmentApplyFrame !== null) return;
    const generation = this.host.styleGeneration();
    this.environmentApplyFrame = this.host.requestFrame(() => {
      this.environmentApplyFrame = null;
      if (this.host.canMutateStyle(generation)) this.applyEnvironmentVectors(generation);
    });
  }

  private scheduleEnvironmentParticles(): void {
    if (this.particleApplyFrame !== null) return;
    const generation = this.host.styleGeneration();
    this.particleApplyFrame = this.host.requestFrame(() => {
      this.particleApplyFrame = null;
      if (this.host.canMutateStyle(generation)) this.applyEnvironmentParticles(generation);
    });
  }

  applyEnvironmentParticles(generation = this.host.styleGeneration()): void {
    const map = this.host.map();
    if (!map || !this.host.canMutateStyle(generation)) return;
    for (const [kind, config] of this.environmentParticles) {
      const layerId = `environment-${kind}-particles`;
      const active = this.activeParticleLayers.get(kind);
      if (!config.visible || !config.fieldUrl || !config.maskUrl) {
        if (map.getLayer(layerId)) map.removeLayer(layerId);
        this.activeParticleLayers.delete(kind);
        if (kind === 'waves') this.setWaveShade(null);
        continue;
      }
      if (map.getLayer(layerId) && active) {
        active.setUrls(config.fieldUrl, config.maskUrl, config.zonePolygon);
        active.setOpacity(this.weatherOpacity);
        continue;
      }
      if (map.getLayer(layerId)) map.removeLayer(layerId);
      const layer = new EnvironmentParticleLayer(
        layerId,
        kind,
        config.fieldUrl,
        config.maskUrl,
        this.weatherOpacity,
        config.zonePolygon,
        kind === 'waves' ? (shade) => this.setWaveShade(shade) : undefined,
      );
      this.activeParticleLayers.set(kind, layer);
      map.addLayer(layer);
    }
  }

  /** The smooth sea-state tint under the wave crests; null takes it away. */
  private setWaveShade(shade: WaveShade | null): void {
    const map = this.host.map();
    if (!map || !this.host.canMutateStyle()) return;
    if (!shade) {
      if (map.getLayer(WAVE_SHADE_LAYER_ID)) map.removeLayer(WAVE_SHADE_LAYER_ID);
      if (map.getSource(WAVE_SHADE_SOURCE_ID)) map.removeSource(WAVE_SHADE_SOURCE_ID);
      return;
    }
    const source = map.getSource(WAVE_SHADE_SOURCE_ID) as maplibregl.ImageSource | undefined;
    if (source) source.updateImage(shade);
    else map.addSource(WAVE_SHADE_SOURCE_ID, { type: 'image', ...shade });
    if (map.getLayer(WAVE_SHADE_LAYER_ID)) return;
    // Under the wave labels and crests.
    const before = ['environment-waves-layer', 'environment-waves-particles'].find((id) => map.getLayer(id));
    map.addLayer({
      id: WAVE_SHADE_LAYER_ID,
      type: 'raster',
      source: WAVE_SHADE_SOURCE_ID,
      paint: { 'raster-opacity': this.weatherOpacity * WAVE_SHADE_OPACITY, 'raster-resampling': 'linear', 'raster-fade-duration': 0 },
    }, before);
  }

  applyEnvironmentVectors(generation = this.host.styleGeneration()): void {
    const map = this.host.map();
    if (!map || !this.host.canMutateStyle(generation)) return;
    for (const [id, config] of this.environmentVectors) {
      const sourceId = `environment-${id}`;
      const layerId = `${sourceId}-layer`;
      const directionLayerId = `${layerId}-direction`;
      const valueLayerId = `${layerId}-values`;
      const samplesLayerId = `${layerId}-samples`;
      if (!config.visible || !config.dataUrl) {
        if (map.getLayer(samplesLayerId)) map.removeLayer(samplesLayerId);
        if (map.getLayer(valueLayerId)) map.removeLayer(valueLayerId);
        if (map.getLayer(directionLayerId)) map.removeLayer(directionLayerId);
        if (map.getLayer(layerId)) map.removeLayer(layerId);
        if (map.getSource(sourceId)) map.removeSource(sourceId);
        continue;
      }
      const source = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
      if (source) source.setData(config.dataUrl);
      else map.addSource(sourceId, { type: 'geojson', data: config.dataUrl });
      if (map.getLayer(layerId)) continue;
      if (id === 'sourceGrid') {
        map.addLayer({
          id: layerId,
          type: 'circle',
          source: sourceId,
          minzoom: 5,
          filter: ['==', ['get', 'featureType'], 'sourceNode'],
          paint: {
            // MapLibre cannot read CSS variables; this mirrors --gb-data-warn.
            'circle-color': '#facc15',
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2.5, 14, 6],
            'circle-opacity': this.weatherOpacity,
            // Mirrors --gb-bg-canvas to keep nodes visible on scalar fields.
            'circle-stroke-color': '#07111f',
            'circle-stroke-width': 1.5,
          },
        });
      } else if (id === 'marineMask') {
        map.addLayer({
          id: layerId,
          type: 'line',
          source: sourceId,
          filter: ['==', ['get', 'featureType'], 'marineMask'],
          paint: {
            // Mirrors --gb-border-active; identifies effective marine coverage.
            'line-color': '#38bdf8',
            'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1, 14, 2.2],
            'line-opacity': this.weatherOpacity * 0.75,
            'line-dasharray': [3, 2],
          },
        });
      } else if (id === 'encDepth') {
        map.addLayer({
          id: layerId,
          type: 'fill',
          source: sourceId,
          filter: ['==', ['get', 'featureType'], 'depthArea'],
          paint: {
            'fill-color': [
              'case',
              ['==', ['get', 'unsafe'], true], '#ef4444',
              ['interpolate', ['linear'], ['coalesce', ['get', 'shallowestDepth'], 50],
                0, '#ef4444', 5, '#facc15', 10, '#38bdf8', 20, '#0e7490'],
            ],
            'fill-opacity': [
              'case',
              ['==', ['get', 'unsafe'], true], 0.42,
              0.2,
            ],
            'fill-antialias': true,
          },
        });
        map.addLayer({
          id: directionLayerId,
          type: 'line',
          source: sourceId,
          minzoom: 10,
          filter: ['==', ['get', 'featureType'], 'depthContour'],
          paint: {
            'line-color': '#7ab3c8',
            'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 16, 2.2],
            'line-opacity': 0.86,
          },
        });
        map.addLayer({
          id: valueLayerId,
          type: 'symbol',
          source: sourceId,
          minzoom: 13,
          filter: ['==', ['get', 'featureType'], 'sounding'],
          layout: {
            'text-field': [
              'to-string',
              ['coalesce', ['get', 'soundingDepth'], ''],
            ],
            'text-size': ['interpolate', ['linear'], ['zoom'], 13, 9, 17, 13],
            'text-allow-overlap': false,
          },
          paint: {
            'text-color': '#2a6080',
            'text-halo-color': '#f0f9fd',
            'text-halo-width': 1.5,
          },
        });
        map.addLayer({
          id: samplesLayerId,
          type: 'circle',
          source: sourceId,
          minzoom: 10,
          filter: ['==', ['get', 'featureType'], 'hazard'],
          paint: {
            'circle-color': '#ef4444',
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 4, 16, 8],
            'circle-opacity': 0.82,
            'circle-stroke-color': '#facc15',
            'circle-stroke-width': 1.5,
          },
        });
      } else if (id === 'wind') {
        // Speed background, only sent with GRIB wind (Beaufort 3 / 4 / 6 / 8 at the stops).
        map.addLayer({
          id: samplesLayerId,
          type: 'fill',
          source: sourceId,
          filter: ['==', ['get', 'featureType'], 'windCell'],
          paint: {
            'fill-color': [
              'interpolate', ['linear'], ['get', 'speedKnots'],
              0, RAMP.deep,
              8, RAMP.cool,
              16, RAMP.mid,
              25, RAMP.warm,
              34, RAMP.hot,
            ],
            'fill-opacity': this.weatherOpacity * 0.5,
            'fill-antialias': false,
          },
        });
        map.addLayer({
          id: layerId,
          type: 'symbol',
          source: sourceId,
          minzoom: 6,
          filter: ['==', ['get', 'featureType'], 'windDirection'],
          layout: {
            'icon-image': [
              'step', ['get', 'speedKnots'],
              windBarbIconId(0),
              2.5, windBarbIconId(5),
              7.5, windBarbIconId(10),
              12.5, windBarbIconId(15),
              17.5, windBarbIconId(20),
              22.5, windBarbIconId(25),
              27.5, windBarbIconId(30),
              32.5, windBarbIconId(35),
              37.5, windBarbIconId(40),
              42.5, windBarbIconId(45),
              47.5, windBarbIconId(50),
              52.5, windBarbIconId(55),
              57.5, windBarbIconId(60),
              62.5, windBarbIconId(65),
              67.5, windBarbIconId(70),
              72.5, windBarbIconId(75),
              77.5, windBarbIconId(80),
              82.5, windBarbIconId(85),
              87.5, windBarbIconId(90),
              92.5, windBarbIconId(95),
              97.5, windBarbIconId(100),
            ],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.72, 10, 0.92, 14, 1.08],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-rotation-alignment': 'map',
            // Meteorological convention: the shaft points FROM the wind source.
            'icon-rotate': ['get', 'directionDeg'],
          },
          paint: {
            'icon-opacity': this.weatherOpacity,
          },
        });
      } else if (id === 'currents') {
        map.addLayer({
          id: layerId,
          type: 'fill',
          source: sourceId,
          filter: ['==', ['get', 'featureType'], 'cell'],
          paint: {
            // Marine current scale; WebGL paint cannot read Glass Bridge tokens.
            'fill-color': [
              'interpolate', ['linear'], ['get', 'speedKnots'],
              0, RAMP.deep,
              0.5, RAMP.cool,
              1, RAMP.mid,
              2, RAMP.hot,
            ],
            'fill-opacity': this.weatherOpacity * 0.48,
            'fill-antialias': false,
          },
        });
        map.addLayer({
          id: directionLayerId,
          type: 'line',
          source: sourceId,
          minzoom: 6,
          filter: ['==', ['get', 'featureType'], 'direction'],
          paint: {
            // Vector geometry avoids font/glyph dependencies across base-map styles.
            'line-color': '#e0f2fe',
            'line-width': [
              'interpolate', ['linear'], ['zoom'],
              6, ['interpolate', ['linear'], ['get', 'speedKnots'], 0, 1.8, 2, 3],
              14, ['interpolate', ['linear'], ['get', 'speedKnots'], 0, 2.8, 2, 4.8],
            ],
            'line-opacity': this.weatherOpacity,
          },
        });
        map.addLayer({
          id: valueLayerId,
          type: 'symbol',
          source: sourceId,
          minzoom: 8,
          filter: ['==', ['get', 'featureType'], 'cell'],
          layout: {
            'text-field': [
              'format',
              ['number-format', ['get', 'speedKnots'], { 'min-fraction-digits': 1, 'max-fraction-digits': 1 }],
              {},
              ' kn',
              { 'font-scale': 0.78 },
            ],
            'text-size': ['interpolate', ['linear'], ['zoom'], 8, 10, 14, 14],
            'text-allow-overlap': false,
            'text-ignore-placement': false,
            'text-optional': true,
          },
          paint: {
            // Mirrors --gb-text-value and --gb-bg-canvas.
            'text-color': LABEL.color,
            'text-halo-color': LABEL.halo,
            'text-halo-width': 2,
            'text-opacity': this.weatherOpacity,
          },
        });
      } else if (id === 'waves') {
        map.addLayer({
          id: layerId,
          type: 'fill',
          source: sourceId,
          filter: ['==', ['get', 'featureType'], 'cell'],
          paint: {
            // Invisible click target for the wave popup; the colour is the smooth tint under it.
            'fill-color': RAMP.cool,
            'fill-opacity': 0,
            'fill-antialias': false,
          },
        });
        map.addLayer({
          id: directionLayerId,
          type: 'symbol',
          source: sourceId,
          minzoom: 6,
          filter: ['==', ['get', 'featureType'], 'waveSymbol'],
          layout: {
            'symbol-placement': 'point',
            // The moving crests show where the waves go: the label only gives height and period.
            'text-field': [
              'format',
              ['to-string', ['/', ['round', ['*', ['get', 'heightMeters'], 10]], 10]],
              {},
              ' m',
              { 'font-scale': 0.8 },
              ['case', ['has', 'periodSeconds'], ['concat', '  ', ['to-string', ['round', ['get', 'periodSeconds']]]], ''],
              {},
              ['case', ['has', 'periodSeconds'], ' s', ''],
              { 'font-scale': 0.8 },
            ],
            'text-size': ['interpolate', ['linear'], ['zoom'], 6, 11, 14, 14],
            'text-padding': 24,
          },
          paint: {
            // Mirrors --gb-text-value and --gb-bg-canvas.
            'text-color': LABEL.color,
            'text-halo-color': LABEL.halo,
            'text-halo-width': 2,
            'text-opacity': this.weatherOpacity,
          },
        });
      } else {
        const ramp = VALUE_RAMPS[id];
        map.addLayer({
          id: layerId,
          type: 'fill',
          source: sourceId,
          filter: ['==', ['get', 'featureType'], 'cell'],
          paint: {
            // Mapped by value, not by point density. Sea temperature keeps its own ramp.
            'fill-color': [
              'interpolate', ['linear'], ['get', 'value'],
              ...(ramp?.stops ?? SEA_TEMPERATURE_STOPS),
            ],
            'fill-opacity': this.weatherOpacity * 0.64,
            'fill-antialias': false,
          },
        });
        if (ramp) {
          map.addLayer({
            id: valueLayerId,
            type: 'symbol',
            source: sourceId,
            filter: ['==', ['get', 'featureType'], 'cell'],
            layout: {
              'text-field': [
                'concat',
                ['to-string', ['/', ['round', ['*', ['get', 'value'], 10 ** ramp.digits]], 10 ** ramp.digits]],
                ['literal', ramp.unit],
              ],
              'text-size': ['interpolate', ['linear'], ['zoom'], 6, 10, 14, 13],
              'text-padding': 14,
            },
            paint: {
              // Mirrors --gb-text-value and --gb-bg-canvas.
              'text-color': LABEL.color,
              'text-halo-color': LABEL.halo,
              'text-halo-width': 2,
              'text-opacity': this.weatherOpacity,
            },
          });
        }
        map.addLayer({
          id: `${layerId}-samples`,
          type: 'circle',
          source: sourceId,
          filter: ['==', ['get', 'featureType'], 'marineSample'],
          paint: {
            'circle-color': ['interpolate', ['linear'], ['get', 'value'], ...SEA_TEMPERATURE_STOPS],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 4, 10, 9, 14, 15],
            'circle-opacity': this.weatherOpacity * 0.72,
            'circle-blur': 0.28,
          },
        });
      }
    }
    orderEnvironmentLayers(map);
  }

  showEnvironmentPopup(lngLat: maplibregl.LngLat, layerId: string, properties: Record<string, unknown>): void {
    const map = this.host.map();
    if (!map) return;
    const kind: EnvironmentPopupKind = layerId.includes('currents')
      ? 'currents'
      : layerId.includes('waves')
        ? 'waves'
        : layerId.includes('wind')
          ? 'wind'
          : 'temperature';
    const details = environmentPopupDetails(kind, properties, this.host.language);
    const content = document.createElement('article');
    content.className = 'environment-feature-popup';

    const header = document.createElement('header');
    header.className = 'environment-feature-popup__header';
    const icon = document.createElement('span');
    icon.className = `environment-feature-popup__icon environment-feature-popup__icon--${kind}`;
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = details.icon;
    const heading = document.createElement('div');
    const eyebrow = document.createElement('span');
    eyebrow.className = 'environment-feature-popup__eyebrow';
    eyebrow.textContent = this.host.language.translate('Conditions at this point');
    const title = document.createElement('strong');
    title.textContent = details.title;
    const position = document.createElement('span');
    position.className = 'environment-feature-popup__position';
    position.textContent = `${Math.abs(lngLat.lat).toFixed(4)}° ${lngLat.lat >= 0 ? 'N' : 'S'} · ${Math.abs(lngLat.lng).toFixed(4)}° ${lngLat.lng >= 0 ? 'E' : 'W'}`;
    heading.append(eyebrow, title, position);
    header.append(icon, heading);

    const hero = document.createElement('section');
    hero.className = 'environment-feature-popup__hero';
    const heroValue = document.createElement('span');
    heroValue.className = 'environment-feature-popup__value';
    heroValue.textContent = details.value;
    const heroUnit = document.createElement('span');
    heroUnit.className = 'environment-feature-popup__unit';
    heroUnit.textContent = details.unit;
    const heroState = document.createElement('span');
    heroState.className = `environment-feature-popup__state environment-feature-popup__state--${details.severity}`;
    heroState.textContent = details.state;
    hero.append(heroValue, heroUnit, heroState);

    const metrics = document.createElement('section');
    metrics.className = 'environment-feature-popup__metrics';
    for (const metric of details.metrics) {
      const card = document.createElement('div');
      card.className = 'environment-feature-popup__metric';
      const label = document.createElement('span');
      label.textContent = metric.label;
      const value = document.createElement('strong');
      value.textContent = metric.value;
      if (metric.bearing !== undefined) {
        const bearing = document.createElement('span');
        bearing.className = 'environment-feature-popup__bearing';
        bearing.style.transform = `rotate(${metric.bearing}deg)`;
        bearing.textContent = '↑';
        bearing.setAttribute('aria-hidden', 'true');
        value.prepend(bearing);
      }
      card.append(label, value);
      metrics.appendChild(card);
    }

    const footer = document.createElement('footer');
    footer.className = 'environment-feature-popup__footer';
    const provenance = document.createElement('span');
    provenance.textContent = details.provenance;
    const advisory = document.createElement('span');
    advisory.textContent = this.host.language.translate('Navigation aid only');
    footer.append(provenance, advisory);

    content.append(header, hero, metrics, footer);
    this.environmentPopup?.remove();
    this.environmentPopup = new maplibregl.Popup({
      anchor: 'top',
      className: 'environment-map-popup',
      closeButton: true,
      closeOnClick: true,
      focusAfterOpen: true,
      maxWidth: 'min(370px, calc(100vw - 24px))',
      offset: 18,
    })
      .setLngLat(lngLat)
      .setDOMContent(content)
      .addTo(map);
  }

  applyWeatherOverlays(generation = this.host.styleGeneration()): void {
    const map = this.host.map();
    if (!map || !this.host.canMutateStyle(generation)) return;

    for (const [id, layer] of this.weatherLayers) {
      const sourceId = `weather-${id}`;
      const layerId = `weather-${id}-layer`;

      if (layer.visible && layer.tileUrl) {
        if (!map.getSource(sourceId)) {
          map.addSource(sourceId, {
            type: 'raster',
            tiles: [layer.tileUrl],
            tileSize: 256,
            minzoom: 3,
            maxzoom: 10,
            attribution: 'Atmospheric forecast &copy; OpenWeatherMap',
          });
        }
        if (!map.getLayer(layerId)) {
          map.addLayer({
            id: layerId,
            type: 'raster',
            source: sourceId,
            paint: {
              'raster-opacity': this.weatherOpacity,
              'raster-fade-duration': 0,
              // Boost low-contrast weather tiles so they remain readable over
              // the dark Glass Bridge chart base at night.
              'raster-brightness-max': 1,
              'raster-saturation': 0.15,
            },
          });
        } else {
          map.setPaintProperty(layerId, 'raster-opacity', this.weatherOpacity);
        }
      } else {
        if (map.getLayer(layerId)) {
          map.removeLayer(layerId);
        }
        if (map.getSource(sourceId)) {
          map.removeSource(sourceId);
        }
      }
    }
  }
}
