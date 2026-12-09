import { describe, expect, it } from 'vitest';
import { TIDE_CHART_HEIGHT, TIDE_CHART_WIDTH, tideChartView } from './tide-chart';
import type { TideWindow } from '../../../../data-access/chart/environment-api.service';

const window = {
  station: { id: 'ihm:29', source: 'ihm', name: 'Vigo', latitude: 42.24, longitude: -8.73 },
  datum: 'Chart datum (IHM)',
  from: '2026-12-10T00:00:00.000Z',
  to: '2026-12-10T12:00:00.000Z',
  extremes: [
    { at: '2026-12-09T21:39:00.000Z', heightMeters: 0.993, type: 'low' },
    { at: '2026-12-10T03:21:00.000Z', heightMeters: 3.458, type: 'high' },
    { at: '2026-12-10T09:34:00.000Z', heightMeters: 0.902, type: 'low' },
  ],
  curve: [
    { at: '2026-12-10T00:00:00.000Z', heightMeters: 2 },
    { at: '2026-12-10T03:20:00.000Z', heightMeters: 3.458 },
    { at: '2026-12-10T12:00:00.000Z', heightMeters: 1 },
  ],
  state: 'forecast',
  fetchedAt: '2026-12-09T20:00:00.000Z',
  attribution: 'IHM',
} as TideWindow;

describe('tideChartView', () => {
  it('scales the curve into the box and keeps only extremes inside the window', () => {
    const view = tideChartView(window, Date.parse('2026-12-10T01:40:00Z'))!;
    expect(view.path.startsWith('M0,')).toBe(true);
    expect(view.path).toContain(`L${TIDE_CHART_WIDTH},`);
    expect(view.extremes.map((e) => e.type)).toEqual(['high', 'low']);
    expect(view.extremes[0]!.y).toBe(4);
    expect(view.nowX).toBeCloseTo(TIDE_CHART_WIDTH * (100 / 720), 1);
    expect(view.heightNow).toBeCloseTo(2.729, 3);
    expect(view.rising).toBe(true);
  });

  it('has no current height outside the window and no chart without a curve', () => {
    const view = tideChartView(window, Date.parse('2026-12-11T00:00:00Z'))!;
    expect(view.nowX).toBeNull();
    expect(view.heightNow).toBeNull();
    expect(view.extremes.every((e) => e.y >= 4 && e.y <= TIDE_CHART_HEIGHT - 4)).toBe(true);
    expect(tideChartView({ ...window, curve: [] }, 0)).toBeNull();
  });
});
