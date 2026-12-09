import { describe, expect, it } from 'vitest';
import type { GribFile } from '../../../../data-access/chart/chart-engine-api.service';
import { gribRows } from './grib-manager.component';

const grib = (id: string, frames: string[]): GribFile => ({
  id,
  label: id,
  source: 'gfs',
  importedAt: '2026-12-09T15:00:00Z',
  runTime: '2026-12-09T12:00:00Z',
  bbox: [-10, 41, -8, 43],
  variables: ['wind'],
  frames: frames.map((validTime) => ({ validTime })),
  sizeBytes: 1,
  expiresAt: frames.at(-1)!,
});

describe('gribRows', () => {
  it('gives the forecast span and marks files whose last time has passed', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    const rows = gribRows([
      grib('fresh', ['2026-12-09T12:00:00Z', '2026-12-11T12:00:00Z']),
      grib('old', ['2026-12-08T00:00:00Z', '2026-12-09T00:00:00Z']),
    ], now);
    expect(rows.map((row) => [row.grib.id, row.from, row.to, row.expired])).toEqual([
      ['fresh', '2026-12-09T12:00:00Z', '2026-12-11T12:00:00Z', false],
      ['old', '2026-12-08T00:00:00Z', '2026-12-09T00:00:00Z', true],
    ]);
  });
});
