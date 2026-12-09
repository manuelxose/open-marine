import { describe, expect, it } from 'vitest';
import { activeTimedLayers, timelineTimes } from './environment-timeline.component';
import type { EnvironmentalLayerDescriptor } from '../../../../data-access/chart/environment-api.service';

const layer = (id: string, validTimes: string[]) => ({ id, validTimes }) as unknown as EnvironmentalLayerDescriptor;

describe('environment timeline', () => {
  it('merges the forecast times of the active layers only, sorted and without repeats', () => {
    const layers = [
      layer('wind', ['2026-12-10T03:00:00Z', '2026-12-10T00:00:00Z']),
      layer('currents', ['2026-12-10T00:00:00Z', '2026-12-10T01:00:00Z']),
      layer('waves', ['2026-12-10T06:00:00Z']),
    ];
    const active = activeTimedLayers({ showWindSpeed: true, showWaves: false, showTemperature: false, showCurrents: true });
    expect(active).toEqual(['wind', 'currents']);
    expect(timelineTimes(layers, active)).toEqual(['2026-12-10T00:00:00Z', '2026-12-10T01:00:00Z', '2026-12-10T03:00:00Z']);
    expect(timelineTimes(layers, [])).toEqual([]);
  });
});
