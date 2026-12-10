import type { DataPoint } from '../../../core/models/datapoint.models';
import type { UnitPreferences } from '../../../core/preferences/preferences.schema';
import { formatAngleDegrees, formatBowAngle, formatCoordinate, formatUtcClock } from '../../../core/formatting/formatters';
import { siToDisplayUnits } from '../../../core/formatting/si-units';
import type { GaugeLevel, GaugeScale } from '../../../shared/components/dials/gauge-dial.component';
import type { DataQuality } from '../../../shared/services/data-quality.service';
import type { InstrumentDefinition } from './instrument-catalog';

export interface InstrumentReading {
  /** In display units; null without fresh data or for text instruments. */
  value: number | null;
  text: string;
  /** Includes the side for signed instruments ("° S"). Empty without data. */
  unit: string;
  quality: DataQuality;
  level: GaugeLevel;
  limit: 'Low' | 'High' | null;
  timestamp: number | null;
  scale: GaugeScale;
  /** Second bearing, in degrees. */
  bugDeg: number | null;
}

type ReadPoint = (path: string) => DataPoint<unknown> | undefined;

/** Factor from the catalogue's unit to the one the user picked. */
function userUnit(unit: string, units: UnitPreferences): { unit: string; factor: number } {
  if (unit === 'kn') return { unit: units.speed, factor: { kn: 1, 'm/s': 0.514444, 'km/h': 1.852 }[units.speed] };
  if (unit === 'm') return { unit: units.depth, factor: { m: 1, ft: 3.28084 }[units.depth] };
  return { unit, factor: 1 };
}

function toScale(def: InstrumentDefinition, factor: number): GaugeScale {
  const times = (value: number | undefined) => (value === undefined ? undefined : value * factor);
  const max = (def.max ?? 0) * factor;
  return {
    min: (def.min ?? 0) * factor,
    // A converted speed scale still ends on a round number.
    max: factor === 1 ? max : Math.ceil(max / 5) * 5,
    warnLow: times(def.warnLow),
    dangerLow: times(def.dangerLow),
    warnHigh: times(def.warnHigh),
    dangerHigh: times(def.dangerHigh),
  };
}

function toLevel(value: number, scale: GaugeScale): Pick<InstrumentReading, 'level' | 'limit'> {
  if (scale.dangerLow !== undefined && value <= scale.dangerLow) return { level: 'danger', limit: 'Low' };
  if (scale.dangerHigh !== undefined && value >= scale.dangerHigh) return { level: 'danger', limit: 'High' };
  if (scale.warnLow !== undefined && value <= scale.warnLow) return { level: 'warn', limit: 'Low' };
  if (scale.warnHigh !== undefined && value >= scale.warnHigh) return { level: 'warn', limit: 'High' };
  return { level: 'ok', limit: null };
}

function toNumber(def: Pick<InstrumentDefinition, 'attitude'>, raw: unknown): number | null {
  const value = def.attitude && raw && typeof raw === 'object' ? (raw as Record<string, unknown>)[def.attitude] : raw;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function formatPosition(raw: unknown): string | null {
  const { latitude, longitude } = (raw ?? {}) as { latitude?: unknown; longitude?: unknown };
  return typeof latitude === 'number' && typeof longitude === 'number'
    ? `${formatCoordinate(latitude, 'lat')}\n${formatCoordinate(longitude, 'lon')}`
    : null;
}

/** One instrument's reading from the current data points. Pure, so every unit and limit rule is testable. */
export function readInstrument(
  def: InstrumentDefinition,
  read: ReadPoint,
  units: UnitPreferences,
  qualityOf: (timestamp: number | null) => DataQuality,
  now: number,
): InstrumentReading {
  const points = def.paths.map(read);
  // A computed value is only as fresh as its oldest input.
  const timestamp = points.every((point) => point) ? Math.min(...points.map((point) => point!.timestamp)) : null;
  const quality = qualityOf(timestamp);
  const { unit, factor } = userUnit(def.unit, units);
  const scale = toScale(def, factor);
  const empty: InstrumentReading = { value: null, text: '---', unit: '', quality, level: 'ok', limit: null, timestamp, scale, bugDeg: null };
  if (timestamp === null || quality === 'stale' || quality === 'missing') return empty;

  const raw = points[0]!.value;
  if (def.format === 'position' || def.format === 'text') {
    const text = def.format === 'position' ? formatPosition(raw) : typeof raw === 'string' ? raw.trim() : null;
    return text ? { ...empty, text: text[0]!.toUpperCase() + text.slice(1) } : empty;
  }

  const inputs = points.map((point) => toNumber(def, point!.value));
  if (inputs.some((value) => value === null)) return empty;
  const readFresh = (path: string): number | null => {
    const point = read(path);
    return point && !['stale', 'missing'].includes(qualityOf(point.timestamp)) ? toNumber({}, point.value) : null;
  };
  const extras = (def.optionalPaths ?? []).map((path) => readFresh(path) ?? 0);
  const si = def.compute ? def.compute([...(inputs as number[]), ...extras]) : inputs[0]!;
  if (si === null || !Number.isFinite(si)) return empty;

  const bug = def.bugPath ? readFresh(def.bugPath) : null;
  const bugDeg = bug === null ? null : siToDisplayUnits(bug, '°');

  switch (def.format) {
    case 'bearing':
      return { ...empty, value: siToDisplayUnits(si, '°', true), text: formatAngleDegrees(si).value.replace('360', '000'), unit, bugDeg };
    case 'bow': {
      const bow = formatBowAngle(si);
      return { ...empty, value: siToDisplayUnits(si, '°'), text: bow.value, unit: bow.unit, bugDeg };
    }
    case 'duration': {
      const minutes = Math.round(si / 60);
      return { ...empty, value: si, text: `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`, unit };
    }
    case 'arrival':
      return { ...empty, value: si, text: formatUtcClock(now + si * 1000).slice(0, 5), unit };
  }

  const value = siToDisplayUnits(si, def.unit) * factor;
  const decimals = def.decimals ?? 1;
  const rounded = +value.toFixed(decimals);
  const side = def.sides && rounded !== 0 ? ` ${def.sides[rounded < 0 ? 0 : 1]}` : '';
  // `+ 0` turns a rounded -0 into 0.
  const text = ((def.sides ? Math.abs(rounded) : rounded) + 0).toFixed(decimals);
  return { ...empty, value, text, unit: unit + side, ...toLevel(value, scale) };
}
