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

const isTruthyProperty = (value: unknown): boolean => value === true || value === 'true' || value === 1;

const compassPoint = (degrees: number): string => {
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'] as const;
  return points[Math.round(((degrees % 360) + 360) % 360 / 45) % points.length]!;
};

const directionMetric = (
  properties: Record<string, unknown>,
  label = 'Dirección',
): EnvironmentPopupMetric => {
  const direction = numericProperty(properties, 'directionDeg', 'direction');
  return direction === null
    ? { label, value: 'Sin dato' }
    : {
        label,
        value: `${compassPoint(direction)} · ${Math.round(direction).toString().padStart(3, '0')}°`,
        bearing: direction,
      };
};

export const environmentPopupDetails = (
  kind: EnvironmentPopupKind,
  properties: Record<string, unknown>,
): EnvironmentPopupDetails => {
  const interpolated = isTruthyProperty(properties['interpolated']);
  const sourceDistance = numericProperty(properties, 'sourceDistanceKm');
  const sampling = interpolated
    ? `Interpolado${sourceDistance !== null ? ` · nodo a ${sourceDistance.toFixed(1)} km` : ''}`
    : 'Nodo del modelo';
  const provider = typeof properties['provider'] === 'string' ? properties['provider'] : null;
  const model = typeof properties['model'] === 'string' ? properties['model'] : null;
  const validTime = typeof properties['validTime'] === 'string'
    ? new Date(properties['validTime']).toLocaleString('es-ES', { timeZone: 'UTC', hour12: false })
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
      ? 'Mar rizada'
      : height < 1.25
        ? 'Marejadilla'
        : height < 2.5
          ? 'Marejada'
          : height < 4
            ? 'Fuerte marejada'
            : 'Mar gruesa';
    return {
      title: 'Oleaje',
      icon: '🌊',
      value: height.toFixed(1),
      unit: 'm Hs',
      state,
      severity: height >= 4 ? 'danger' : height >= 2.5 ? 'caution' : 'normal',
      metrics: [
        directionMetric(properties, 'Procedencia'),
        ...(period === null ? [] : [{ label: 'Periodo medio', value: `${period.toFixed(1)} s` }]),
        ...(maximum === null ? [] : [{ label: 'Altura máxima', value: `${maximum.toFixed(1)} m` }]),
        ...(swell === null ? [] : [{
          label: 'Mar de fondo',
          value: `${swell.toFixed(1)} m${swellPeriod === null ? '' : ` · ${swellPeriod.toFixed(1)} s`}`,
        }]),
        ...(windSea === null ? [] : [{ label: 'Mar de viento', value: `${windSea.toFixed(1)} m` }]),
      ].filter((metric) => metric.value !== 'Sin dato'),
      provenance,
    };
  }

  if (kind === 'currents') {
    const speed = numericProperty(properties, 'speedKnots') ?? 0;
    return {
      title: 'Corriente superficial',
      icon: '↝',
      value: speed.toFixed(2),
      unit: 'kn',
      state: speed < 0.3 ? 'Floja' : speed < 1 ? 'Moderada' : speed < 2 ? 'Fuerte' : 'Muy fuerte',
      severity: speed >= 2 ? 'danger' : speed >= 1 ? 'caution' : 'normal',
      metrics: [
        directionMetric(properties),
        {
          label: 'Velocidad',
          value: `${(speed * 0.514444).toFixed(2)} m/s`,
        },
      ],
      provenance,
    };
  }

  if (kind === 'wind') {
    const speed = numericProperty(properties, 'speedKnots') ?? 0;
    const gust = numericProperty(properties, 'gustKnots');
    return {
      title: 'Viento',
      icon: '↗',
      value: speed.toFixed(1),
      unit: 'kn',
      state: speed < 7 ? 'Flojo' : speed < 17 ? 'Moderado' : speed < 28 ? 'Fresco' : 'Fuerte',
      severity: speed >= 28 ? 'danger' : speed >= 17 ? 'caution' : 'normal',
      metrics: [
        directionMetric(properties, 'Procedencia'),
        { label: 'Racha', value: gust === null ? 'Sin dato' : `${gust.toFixed(1)} kn` },
      ],
      provenance,
    };
  }

  const temperature = numericProperty(properties, 'value') ?? 0;
  return {
    title: 'Temperatura del mar',
    icon: '°',
    value: temperature.toFixed(1),
    unit: '°C',
    state: 'Superficie',
    severity: 'normal',
    metrics: [],
    provenance,
  };
};
