import type * as maplibregl from 'maplibre-gl';
import type { Position } from 'geojson';
import type { IhmFeatureInfoFeature } from '../../../data-access/chart/chart-engine-api.service';
import { METERS_PER_NM, projectDestination } from '../../../core/calculations/navigation';

export const iconCache = new Map<string, ImageData>();

export function createCircleMeters(center: [number, number], radiusMeters: number, points = 64): any {
  const coords: Position[] = [];
  for (let i = 0; i < points; i++) {
    const bearing = (i / points) * 360;
    const point = projectDestination({ lat: center[1], lon: center[0] }, bearing, radiusMeters);
    coords.push([point.lon, point.lat]);
  }
  if (coords.length > 0 && coords[0]) {
    coords.push(coords[0]); // Close polygon
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [coords] },
        properties: {},
      },
    ],
  };
}

export function createChartInformationFeature(feature: IhmFeatureInfoFeature): HTMLElement {
  const card = document.createElement('section');
  card.className = 'chart-information-popup__feature';
  const header = document.createElement('header');
  const title = document.createElement('strong');
  title.textContent = feature.title;
  header.append(title);
  if (feature.objectClass) {
    const badge = document.createElement('span');
    badge.className = 'chart-information-popup__badge';
    badge.textContent = feature.objectClass;
    header.append(badge);
  }
  if (feature.cell) {
    const cell = document.createElement('small');
    cell.textContent = feature.cell;
    header.append(cell);
  }
  card.append(header);
  if (feature.attributes.length > 0) {
    const attributes = document.createElement('dl');
    for (const attribute of feature.attributes) {
      const term = document.createElement('dt');
      term.textContent = attribute.acronym
        ? `${attribute.label} (${attribute.acronym})`
        : attribute.label;
      const value = document.createElement('dd');
      value.textContent = attribute.value;
      attributes.append(term, value);
    }
    card.append(attributes);
  }
  return card;
}

export function orderEnvironmentLayers(map: maplibregl.Map): void {
  if (typeof map.moveLayer !== 'function' || typeof map.getStyle !== 'function') return;
  const depthAreaId = 'environment-encDepth-layer';
  const depthDetailIds = [
    'environment-marineMask-layer',
    'environment-encDepth-layer-direction',
    'environment-encDepth-layer-values',
    'environment-encDepth-layer-samples',
  ];
  const layerIds = (map.getStyle().layers ?? []).map((layer) => layer.id);
  const firstEnvironmentalField = layerIds.find((id) =>
    id.startsWith('environment-')
    && id !== depthAreaId
    && !depthDetailIds.includes(id));

  // Conservative depth tint belongs above the base chart, but below weather
  // fields. Contours, soundings, hazards and the effective-mask outline remain
  // readable above those fields while staying below navigation/AIS overlays.
  if (map.getLayer(depthAreaId) && firstEnvironmentalField) {
    map.moveLayer(depthAreaId, firstEnvironmentalField);
  }
  const firstNavigationLayer = layerIds.find((id) => id.startsWith('chart-'));
  for (const layerId of depthDetailIds) {
    if (!map.getLayer(layerId)) continue;
    if (firstNavigationLayer && map.getLayer(firstNavigationLayer)) {
      map.moveLayer(layerId, firstNavigationLayer);
    } else {
      map.moveLayer(layerId);
    }
  }
}

export function createCircle(center: [number, number], radiusNm: number, points = 64): any {
  const coords: Position[] = [];
  const radiusMeters = radiusNm * METERS_PER_NM;

  // Project points for the circle using geodesic projection
  for (let i = 0; i < points; i++) {
    const bearing = (i / points) * 360;
    const point = projectDestination({ lat: center[1], lon: center[0] }, bearing, radiusMeters);
    coords.push([point.lon, point.lat]);
  }
  if (coords.length > 0 && coords[0]) {
    coords.push(coords[0]); // Close the polygon
  }

  return {
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [coords],
    },
    properties: {},
  };
}

export function parseHexColor(hex: string): { r: number; g: number; b: number } | null {
  const value = hex.trim().replace('#', '');
  if (/^[0-9a-fA-F]{3}$/.test(value)) {
    const rDigit = value.slice(0, 1);
    const gDigit = value.slice(1, 2);
    const bDigit = value.slice(2, 3);
    const r = Number.parseInt(rDigit + rDigit, 16);
    const g = Number.parseInt(gDigit + gDigit, 16);
    const b = Number.parseInt(bDigit + bDigit, 16);
    return { r, g, b };
  }

  if (/^[0-9a-fA-F]{6}$/.test(value)) {
    const r = Number.parseInt(value.slice(0, 2), 16);
    const g = Number.parseInt(value.slice(2, 4), 16);
    const b = Number.parseInt(value.slice(4, 6), 16);
    return { r, g, b };
  }

  return null;
}

export function createWindArrowIcon(color: string): ImageData {
  const cacheKey = `wind-arrow:${color}`;
  const cached = iconCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new ImageData(size, size);
  }
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = color;
  ctx.strokeStyle = '#052e2b';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(size / 2, 5);
  ctx.lineTo(size - 8, size - 10);
  ctx.lineTo(size / 2, size - 23);
  ctx.lineTo(8, size - 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  const imageData = ctx.getImageData(0, 0, size, size);
  iconCache.set(cacheKey, imageData);
  return imageData;
}

export function createWindBarbIcon(speedKnots: number): ImageData {
  const roundedSpeed = Math.max(0, Math.min(100, Math.round(speedKnots / 5) * 5));
  const cacheKey = `weather-wind-barb:${roundedSpeed}`;
  const cached = iconCache.get(cacheKey);
  if (cached) return cached;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new ImageData(size, size);

  ctx.clearRect(0, 0, size, size);
  // Draw in the original 96-unit coordinate system on a 128 px backing
  // canvas. Registered at pixelRatio 3, this keeps barbs crisp without
  // increasing their footprint or collision cost.
  ctx.scale(4 / 3, 4 / 3);
  // Canvas/MapLibre images cannot consume CSS tokens. These mirror
  // --gb-bg-canvas (outline) and --gb-text-value (meteorological symbol).
  const outline = '#07131f';
  const foreground = '#eaf7ff';
  const originX = 42;
  const originY = 78;
  const tipY = 10;

  const draw = (color: string, width: number): void => {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (roundedSpeed < 3) {
      ctx.beginPath();
      ctx.arc(originX, originY, 9, 0, Math.PI * 2);
      ctx.stroke();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(originX, tipY);
    ctx.stroke();

    let remaining = roundedSpeed;
    let y = tipY + 3;
    while (remaining >= 50) {
      ctx.beginPath();
      ctx.moveTo(originX, y);
      ctx.lineTo(originX + 27, y + 11);
      ctx.lineTo(originX, y + 15);
      ctx.closePath();
      ctx.fill();
      remaining -= 50;
      y += 17;
    }
    while (remaining >= 10) {
      ctx.beginPath();
      ctx.moveTo(originX, y);
      ctx.lineTo(originX + 27, y + 11);
      ctx.stroke();
      remaining -= 10;
      y += 10;
    }
    if (remaining >= 5) {
      ctx.beginPath();
      ctx.moveTo(originX, y);
      ctx.lineTo(originX + 15, y + 6);
      ctx.stroke();
    }
  };

  draw(outline, 8);
  draw(foreground, 4);
  const imageData = ctx.getImageData(0, 0, size, size);
  iconCache.set(cacheKey, imageData);
  return imageData;
}

export function createWaveIcon(crests: 1 | 2 | 3): ImageData {
  const cacheKey = `material-wave-icon:v1:${crests}`;
  const cached = iconCache.get(cacheKey);
  if (cached) return cached;

  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new ImageData(size, size);

  ctx.clearRect(0, 0, size, size);
  // Canvas/MapLibre images cannot consume CSS tokens. Palette mirrors
  // --gb-bg-canvas, --gb-tick-reference, --gb-data-warn and
  // --gb-needle-primary for low/moderate/high sea states.
  const foreground = crests === 1 ? '#38bdf8' : crests === 2 ? '#facc15' : '#f97316';
  const outline = '#07111f';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Google Material Symbols rounded "tsunami" path, Apache-2.0. The source
  // SVG and notice live in public/assets/icons.
  const wavePath = new Path2D('M481-157q-30 20-64.5 28.5T347-120q-35 0-69-9.5T213-157q-22 13-45.5 21.5T119-123q-16 2-27.5-9T80-160q0-17 11-29t28-16q19-5 35.5-13t32.5-19q11-8 25.5-8t25.5 8q24 17 52 26.5t57 9.5q29 0 57.5-9t52.5-26q11-8 25-7.5t25 8.5q24 17 51.5 25.5T615-201q30 0 58-10.5t53-27.5q11-7 23-7.5t23 7.5q16 11 32 20t35 14q17 5 29 16.5t12 28.5q0 17-12 28.5t-29 8.5q-24-4-46.5-13T749-157q-30 18-64.5 27.5T615-120q-35 0-69.5-9.5T481-157ZM80-300v-80q0-97 37.5-181T220-707q65-62 152.5-97.5T560-840q17 0 35.5.5T631-836q20 3 29.5 21t.5 36q-10 21-15.5 42t-5.5 44q0 55 39 94t94 39h67q17 0 28.5 11.5T880-520q0 17-11.5 28.5T840-480h-67q-89 0-151-62t-62-151q0-14 2-29.5t6-30.5q-74 18-121 76.5T400-540q0 36 11.5 68.5T444-410l13-9q11-8 23-8t23 8q23 16 53.5 27t58.5 11q28 0 58.5-11t53.5-27q11-7 22.5-7.5T772-420l22 15q11 6 22.5 11.5T840-385q17 5 28.5 16.5T880-340q0 17-12 28.5t-29 8.5q-23-4-45.5-12.5T749-337q-32 20-65 28.5t-69 8.5q-36 0-72-10t-62-27q-31 19-65 27.5t-69 9.5q-35 1-69-9t-65-28q-31 18-64.5 27.5T80-300Zm265-81h10q5 0 10-1-22-35-33.5-75T320-540q0-81 37-146.5T460-794v44q-62 16-114.5 48.5t-92 78.5Q214-577 190-520.5T161-400q8-5 15-9t14-9q11-8 23-8.5t23 7.5q9 6 18 11t19 10q17 8 35 12.5t37 4.5Zm-34-207Z');
  ctx.save();
  ctx.translate(0, size);
  ctx.scale(size / 960, size / 960);
  ctx.strokeStyle = outline;
  ctx.fillStyle = foreground;
  ctx.lineWidth = 46;
  ctx.stroke(wavePath);
  ctx.fill(wavePath);
  ctx.restore();
  const imageData = ctx.getImageData(0, 0, size, size);
  iconCache.set(cacheKey, imageData);
  return imageData;
}

/** Shared DOM element factory for enterprise vector labels */
export function labelElement(borderColor: string): HTMLDivElement {
  const el = document.createElement('div');
  el.style.padding = '4px 10px';
  el.style.borderRadius = '6px';
  el.style.background = 'rgba(2, 15, 23, 0.92)';
  el.style.border = '1.5px solid rgba(255, 255, 255, 0.4)';
  el.style.color = '#f8fafc';
  el.style.font = '600 12px/1.3 system-ui, sans-serif';
  el.style.whiteSpace = 'nowrap';
  el.style.pointerEvents = 'none';
  el.style.letterSpacing = '0.02em';
  el.style.backdropFilter = 'blur(8px)';
  el.style.boxShadow = '0 2px 12px rgba(0,0,0,0.5)';
  el.style.borderColor = borderColor;
  return el;
}

/** Vertical offset of a vessel label above its vector endpoint (marker anchor: bottom). */
export const VESSEL_LABEL_OFFSET_Y = -24;
const VESSEL_LABEL_HEIGHT = 24; // 12px/1.3 text + 4px padding + borders
const VESSEL_LABEL_GAP = 4;

/** Width of a `labelElement` estimated from its text, so placement needs no DOM read (no reflow). */
export function estimateLabelWidth(text: string): number {
  return Math.ceil(text.length * 7.2) + 24;
}

/**
 * Vertical offsets that keep vessel labels (COG, HDG, wind) from covering each other.
 * `anchors` are the endpoints in screen pixels, in priority order: each label takes the first
 * slot (above, further above, below, …) that is clear of the labels placed before it.
 */
export function stackLabelOffsets(anchors: readonly { x: number; y: number; width: number }[]): number[] {
  const step = VESSEL_LABEL_HEIGHT + VESSEL_LABEL_GAP;
  const base = VESSEL_LABEL_OFFSET_Y;
  // Mirrored below the endpoint: the label's top sits the same gap under the point as above it.
  const below = -base + VESSEL_LABEL_HEIGHT;
  const candidates = [base, base - step, below, base - 2 * step, below + step, base - 3 * step];
  const placed: { left: number; right: number; top: number; bottom: number }[] = [];
  return anchors.map(({ x, y, width }) => {
    const boxAt = (dy: number) => ({
      left: x - width / 2,
      right: x + width / 2,
      top: y + dy - VESSEL_LABEL_HEIGHT,
      bottom: y + dy,
    });
    const clear = (box: ReturnType<typeof boxAt>) =>
      placed.every((p) => box.right <= p.left || box.left >= p.right || box.bottom <= p.top || box.top >= p.bottom);
    const dy = candidates.find((c) => clear(boxAt(c))) ?? candidates[0]!;
    placed.push(boxAt(dy));
    return dy;
  });
}
