import type { LanguageService } from '../../../core/services/language.service';

export type EnvironmentPopupKind = 'waves' | 'currents' | 'wind' | 'temperature';
export type EnvironmentSeverity = 'normal' | 'caution' | 'danger';

export interface EnvironmentPopupMetric {
  label: string;
  value: string;
  bearing?: number;
}

export interface EnvironmentPopupDetails {
  title: string;
  icon: string;
  value: string;
  unit: string;
  state: string;
  severity: EnvironmentSeverity;
  metrics: EnvironmentPopupMetric[];
  provenance: string;
}

const numericProperty = (
  properties: Record<string, unknown>,
  ...keys: string[]
): number | null => {
  for (const key of keys) {
    const raw = properties[key];
    if ((typeof raw === 'number' || typeof raw === 'string') && Number.isFinite(Number(raw))) {
      return Number(raw);
    }
  }
  return null;
};

/** Atmospheric cell layers, by the `layer` property the chart engine puts on each cell. */
const ATMOSPHERE: Record<string, { title: string; unit: string; digits: number }> = {
  airTemperature: { title: 'Air temperature', unit: '°C', digits: 1 },
  precipitation: { title: 'Precipitation', unit: 'mm', digits: 1 },
  clouds: { title: 'Cloud cover', unit: '%', digits: 0 },
  pressure: { title: 'Pressure', unit: 'hPa', digits: 0 },
};

const isTruthyProperty = (value: unknown): boolean => value === true || value === 'true' || value === 1;

const compassPoint = (degrees: number): string => {
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
  return points[Math.round(((degrees % 360) + 360) % 360 / 45) % points.length]!;
};

export const environmentPopupDetails = (
  kind: EnvironmentPopupKind,
  properties: Record<string, unknown>,
  language: Pick<LanguageService, 'translate' | 'getCurrentLanguage'>,
): EnvironmentPopupDetails => {
  const t = language.translate.bind(language);
  const directionMetric = (label: string): EnvironmentPopupMetric | null => {
    const direction = numericProperty(properties, 'directionDeg', 'direction');
    return direction === null
      ? null
      : {
          label: t(label),
          value: `${t(compassPoint(direction))} · ${Math.round(direction).toString().padStart(3, '0')}°`,
          bearing: direction,
        };
  };
  const interpolated = isTruthyProperty(properties['interpolated']);
  const sourceDistance = numericProperty(properties, 'sourceDistanceKm');
  const sampling = interpolated
    ? sourceDistance === null
      ? t('Interpolated')
      : t('Interpolated, node at {distance} km', { distance: sourceDistance.toFixed(1) })
    : t('Model node');
  const provider = typeof properties['provider'] === 'string' ? properties['provider'] : null;
  const model = typeof properties['model'] === 'string' ? properties['model'] : null;
  const validTime = typeof properties['validTime'] === 'string'
    ? new Date(properties['validTime']).toLocaleString(language.getCurrentLanguage() === 'es' ? 'es-ES' : 'en-GB', { timeZone: 'UTC', hour12: false })
    : null;
  const provenance = [
    sampling,
    provider,
    model && model !== provider ? model : null,
    validTime ? `${validTime} UTC` : null,
  ].filter(Boolean).join(' · ');

  if (kind === 'waves') {
    const height = numericProperty(properties, 'heightMeters', 'significantHeight') ?? 0;
    const period = numericProperty(properties, 'periodSeconds', 'meanPeriod');
    const maximum = numericProperty(properties, 'maximumHeight');
    const swell = numericProperty(properties, 'primarySwellHeight');
    const swellPeriod = numericProperty(properties, 'primarySwellPeriod');
    const windSea = numericProperty(properties, 'windSeaHeight');
    const state = height < 0.5
      ? t('Smooth')
      : height < 1.25
        ? t('Slight')
        : height < 2.5
          ? t('Moderate sea')
          : height < 4
            ? t('Rough sea')
            : t('Very rough sea');
    return {
      title: t('Waves'),
      icon: '🌊',
      value: height.toFixed(1),
      unit: 'm Hs',
      state,
      severity: height >= 4 ? 'danger' : height >= 2.5 ? 'caution' : 'normal',
      metrics: [
        directionMetric('From'),
        ...(period === null ? [] : [{ label: t('Mean period'), value: `${period.toFixed(1)} s` }]),
        ...(maximum === null ? [] : [{ label: t('Maximum height'), value: `${maximum.toFixed(1)} m` }]),
        ...(swell === null ? [] : [{
          label: t('Swell'),
          value: `${swell.toFixed(1)} m${swellPeriod === null ? '' : ` · ${swellPeriod.toFixed(1)} s`}`,
        }]),
        ...(windSea === null ? [] : [{ label: t('Wind sea'), value: `${windSea.toFixed(1)} m` }]),
      ].filter((metric) => metric !== null),
      provenance,
    };
  }

  if (kind === 'currents') {
    const speed = numericProperty(properties, 'speedKnots') ?? 0;
    return {
      title: t('Surface current'),
      icon: '↝',
      value: speed.toFixed(2),
      unit: 'kn',
      state: t(speed < 0.3 ? 'Weak current' : speed < 1 ? 'Moderate current' : speed < 2 ? 'Strong current' : 'Very strong current'),
      severity: speed >= 2 ? 'danger' : speed >= 1 ? 'caution' : 'normal',
      metrics: [
        directionMetric('Direction'),
        { label: t('Speed'), value: `${(speed * 0.514444).toFixed(2)} m/s` },
      ].filter((metric) => metric !== null),
      provenance,
    };
  }

  if (kind === 'wind') {
    const speed = numericProperty(properties, 'speedKnots') ?? 0;
    const gust = numericProperty(properties, 'gustKnots');
    return {
      title: t('Wind'),
      icon: '↗',
      value: speed.toFixed(1),
      unit: 'kn',
      state: t(speed < 7 ? 'Light' : speed < 17 ? 'Moderate' : speed < 28 ? 'Fresh' : 'Strong'),
      severity: speed >= 28 ? 'danger' : speed >= 17 ? 'caution' : 'normal',
      metrics: [
        directionMetric('From'),
        { label: t('Gust'), value: gust === null ? t('No data') : `${gust.toFixed(1)} kn` },
      ].filter((metric) => metric !== null),
      provenance,
    };
  }

  const value = numericProperty(properties, 'value') ?? 0;
  const atmosphere = ATMOSPHERE[String(properties['layer'])];
  return {
    title: t(atmosphere?.title ?? 'Sea temperature'),
    icon: '°',
    value: value.toFixed(atmosphere?.digits ?? 1),
    unit: atmosphere?.unit ?? '°C',
    state: t(atmosphere ? 'Current conditions' : 'Surface'),
    severity: 'normal',
    metrics: [],
    provenance,
  };
};
