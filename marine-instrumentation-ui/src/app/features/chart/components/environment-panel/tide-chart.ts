import type { TideWindow } from '../../../../data-access/chart/environment-api.service';

export const TIDE_CHART_WIDTH = 300;
export const TIDE_CHART_HEIGHT = 72;

export interface TideChartView {
  /** SVG path of the height curve in a TIDE_CHART_WIDTH × TIDE_CHART_HEIGHT box. */
  path: string;
  /** x of "now", null when now is outside the window. */
  nowX: number | null;
  heightNow: number | null;
  rising: boolean | null;
  min: number;
  max: number;
  extremes: Array<TideWindow['extremes'][number] & { x: number; y: number }>;
}

/** Curve, current height and trend for the panel; heights scale between the window's lowest and highest. */
export const tideChartView = (window: TideWindow, nowMs: number): TideChartView | null => {
  const points = window.curve.map((point) => ({ ms: Date.parse(point.at), h: point.heightMeters }));
  if (points.length < 2) return null;
  const from = Date.parse(window.from);
  const span = Date.parse(window.to) - from;
  const inWindow = window.extremes.filter((e) => Date.parse(e.at) >= from && Date.parse(e.at) <= from + span);
  const heights = [...points.map((point) => point.h), ...inWindow.map((e) => e.heightMeters)];
  const min = Math.min(...heights);
  const max = Math.max(...heights);
  const x = (ms: number) => Math.round(((ms - from) / span) * TIDE_CHART_WIDTH * 10) / 10;
  const y = (h: number) => Math.round((TIDE_CHART_HEIGHT - 4 - ((h - min) / (max - min || 1)) * (TIDE_CHART_HEIGHT - 8)) * 10) / 10;
  const next = points.findIndex((point) => point.ms > nowMs);
  const inside = next > 0;
  const a = inside ? points[next - 1]! : null;
  const b = inside ? points[next]! : null;
  return {
    path: points.map((point, i) => `${i === 0 ? 'M' : 'L'}${x(point.ms)},${y(point.h)}`).join(' '),
    nowX: nowMs >= from && nowMs <= from + span ? x(nowMs) : null,
    heightNow: a && b ? a.h + ((b.h - a.h) * (nowMs - a.ms)) / (b.ms - a.ms) : null,
    rising: a && b ? b.h > a.h : null,
    min,
    max,
    extremes: inWindow.map((e) => ({ ...e, x: x(Date.parse(e.at)), y: y(e.heightMeters) })),
  };
};
