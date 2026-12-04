import { AisNavStatus, type AisTarget } from '../../../core/models/ais.model';
import { isPositionValue, type PositionValue } from '../../../state/datapoints/datapoint.selectors';
import type { DataPoint } from '../../../core/models/datapoint.models';
import type { ChartWaypointVm } from '../types/chart-vm';
import { type MapWaypoint } from './waypoint.service';
import { formatFixed } from '../../../core/calculations/navigation';

export function isTargetExpired(
  target: AisTarget,
  removeAfterMinutes: number,
  nowMs: number,
): boolean {
  const removeMs = positiveOr(removeAfterMinutes, 9) * 60_000;
  return getTargetAgeMs(target, nowMs) >= removeMs;
}

export function getTargetAgeMs(target: AisTarget, nowMs: number): number {
  if (typeof target.lastUpdated !== 'number' || !Number.isFinite(target.lastUpdated)) {
    return 0;
  }
  return Math.max(0, nowMs - target.lastUpdated);
}

export function positiveOr(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function resolveNavStatus(rawStatus: unknown): AisNavStatus | null {
  if (typeof rawStatus === 'number' && Number.isInteger(rawStatus)) {
    return rawStatus as AisNavStatus;
  }
  if (typeof rawStatus !== 'string') {
    return null;
  }

  const normalized = rawStatus.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  if (/^\d+$/.test(normalized)) {
    return Number.parseInt(normalized, 10) as AisNavStatus;
  }
  if (normalized.includes('moored')) {
    return AisNavStatus.Moored;
  }
  if (normalized.includes('anchor')) {
    return AisNavStatus.AtAnchor;
  }
  if (normalized.includes('fishing')) {
    return AisNavStatus.EngagedInFishing;
  }

  return null;
}

export function formatUtcClock(date: Date): string {
  const hours = date.getUTCHours().toString().padStart(2, '0');
  const minutes = date.getUTCMinutes().toString().padStart(2, '0');
  const seconds = date.getUTCSeconds().toString().padStart(2, '0');
  return `${hours}:${minutes}:${seconds} UTC`;
}

export function formatLocalClock(date: Date): string {
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const seconds = date.getSeconds().toString().padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

export function formatTtg(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours) || hours < 0) {
    return '--';
  }
  const totalMinutes = Math.max(0, Math.round(hours * 60));
  const ttgHours = Math.floor(totalMinutes / 60);
  const ttgMinutes = totalMinutes % 60;
  if (ttgHours === 0) {
    return `${ttgMinutes}m`;
  }
  return `${ttgHours}h ${ttgMinutes.toString().padStart(2, '0')}m`;
}

export function extractPosition(point: DataPoint<PositionValue> | undefined): PositionValue | null {
  if (!point?.value || !isPositionValue(point.value)) {
    return null;
  }
  return point.value;
}

export function mapWaypoint(waypoint: MapWaypoint): ChartWaypointVm {
  return {
    id: waypoint.id,
    name: waypoint.name,
    lat: waypoint.lat,
    lon: waypoint.lon,
    createdAt: waypoint.createdAt,
    positionLabel: `${formatFixed(waypoint.lat, 4)}, ${formatFixed(waypoint.lon, 4)}`,
  };
}

/** Web Mercator ground resolution (meters per screen pixel) at a latitude and zoom. */
export function metersPerPixel(lat: number, zoom: number): number {
  return (156543.03392804097 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}
