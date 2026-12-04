import type { VesselTypeFilter } from '../../../core/models/chart-vessel-types';
import { iconCache, parseHexColor } from './maplibre-helpers';
import {
  TRUE_WIND_ARROW_LIGHT_ID,
  TRUE_WIND_ARROW_MODERATE_ID,
  TRUE_WIND_ARROW_STRONG_ID,
} from './maplibre-layer-ids';

export function toHexColor(rgb: { r: number; g: number; b: number }): string {
  const clamp = (value: number): number => Math.max(0, Math.min(255, value));
  return `#${[rgb.r, rgb.g, rgb.b]
    .map((channel) => clamp(channel).toString(16).padStart(2, '0'))
    .join('')}`;
}

export function adjustHexColor(hex: string, factor: number): string {
  const rgb = parseHexColor(hex);
  if (!rgb) {
    return hex;
  }

  const apply = (channel: number): number => {
    if (factor >= 0) {
      return Math.round(channel + (255 - channel) * factor);
    }
    return Math.round(channel * (1 + factor));
  };

  return toHexColor({
    r: apply(rgb.r),
    g: apply(rgb.g),
    b: apply(rgb.b),
  });
}

export function createVesselIcon(color1: string, color2: string, withSails = true): ImageData {
  const cacheKey = `vessel:${color1}:${color2}:${withSails}`;
  const cached = iconCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new ImageData(size, size);
  }

  ctx.clearRect(0, 0, size, size);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 10;

  const cx = size / 2;
  const cy = size / 2;

  // Hull
  const bowY = cy - 36;
  const sternY = cy + 34;
  const beamHalf = 18;
  const hullGradient = ctx.createLinearGradient(0, bowY, 0, sternY);
  hullGradient.addColorStop(0, color2);
  hullGradient.addColorStop(1, color1);
  ctx.fillStyle = hullGradient;
  ctx.strokeStyle = adjustHexColor(color1, -0.15);
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(cx, bowY);
  ctx.bezierCurveTo(cx + 24, bowY + 18, cx + beamHalf, sternY - 8, cx + beamHalf, sternY);
  ctx.lineTo(cx - beamHalf, sternY);
  ctx.bezierCurveTo(cx - beamHalf, sternY - 8, cx - 24, bowY + 18, cx, bowY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  if (withSails) {
    const sailFill = adjustHexColor(color2, 0.52);
    const sailStroke = adjustHexColor(color1, 0.12);

    // Mast
    ctx.strokeStyle = adjustHexColor(color1, -0.3);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 20);
    ctx.lineTo(cx, cy - 26);
    ctx.stroke();

    // Main sail
    ctx.fillStyle = sailFill;
    ctx.strokeStyle = sailStroke;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 24);
    ctx.lineTo(cx + 18, cy + 12);
    ctx.lineTo(cx, cy + 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Jib sail
    ctx.beginPath();
    ctx.moveTo(cx, cy - 22);
    ctx.lineTo(cx - 15, cy + 2);
    ctx.lineTo(cx, cy + 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cockpit dot
    ctx.fillStyle = adjustHexColor(color2, 0.3);
    ctx.beginPath();
    ctx.arc(cx, cy + 12, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const imageData = ctx.getImageData(0, 0, size, size);
  iconCache.set(cacheKey, imageData);
  return imageData;
}

export function createAisObjectIcon(
  kind: 'navigation-aid' | 'shore-station' | 'sart',
  dangerous = false,
): ImageData {
  const cacheKey = `ais-object:${kind}:${dangerous}`;
  const cached = iconCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new ImageData(size, size);
  }

  const cx = size / 2;
  const cy = size / 2;
  const accent = dangerous
    ? '#dc2626'
    : kind === 'navigation-aid'
      ? '#f59e0b'
      : kind === 'sart'
        ? '#ef4444'
        : '#38bdf8';
  const stroke = adjustHexColor(accent, -0.35);
  const fill = adjustHexColor(accent, 0.24);

  ctx.clearRect(0, 0, size, size);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 10;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = stroke;
  ctx.fillStyle = fill;
  ctx.lineWidth = 5;

  if (kind === 'shore-station') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 42);
    ctx.lineTo(cx + 28, cy + 34);
    ctx.lineTo(cx - 28, cy + 34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 4;
    for (const radius of [22, 34]) {
      ctx.beginPath();
      ctx.arc(cx, cy - 24, radius, -0.85, -0.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy - 24, radius, Math.PI + 0.2, Math.PI + 0.85);
      ctx.stroke();
    }
    const imageData = ctx.getImageData(0, 0, size, size);
    iconCache.set(cacheKey, imageData);
    return imageData;
  }

  if (kind === 'sart') {
    ctx.beginPath();
    ctx.arc(cx, cy, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(cx - 18, cy);
    ctx.lineTo(cx + 18, cy);
    ctx.moveTo(cx, cy - 18);
    ctx.lineTo(cx, cy + 18);
    ctx.stroke();
    const imageData = ctx.getImageData(0, 0, size, size);
    iconCache.set(cacheKey, imageData);
    return imageData;
  }

  ctx.beginPath();
  ctx.moveTo(cx, cy - 42);
  ctx.lineTo(cx + 34, cy);
  ctx.lineTo(cx, cy + 42);
  ctx.lineTo(cx - 34, cy);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = stroke;
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ctx.fill();

  const imageData = ctx.getImageData(0, 0, size, size);
  iconCache.set(cacheKey, imageData);
  return imageData;
}

export function createAisIcon(
  fillColor: string,
  strokeColor: string,
  type: VesselTypeFilter,
): ImageData {
  return createVesselIcon(strokeColor, fillColor, type === 'sailing');
}

export function createDangerousAisIcon(baseColor: string, type: VesselTypeFilter): ImageData {
  return createAisIcon(adjustHexColor(baseColor, 0.12), '#dc2626', type);
}

export function windColor(speedMps: number): string {
  if (speedMps >= 10.8) return '#ef4444';
  if (speedMps >= 5.5) return '#f59e0b';
  return '#22c55e';
}

export function windArrowIcon(speedMps: number): string {
  if (speedMps >= 10.8) return TRUE_WIND_ARROW_STRONG_ID;
  if (speedMps >= 5.5) return TRUE_WIND_ARROW_MODERATE_ID;
  return TRUE_WIND_ARROW_LIGHT_ID;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}
