import { downloadRows } from './chart-downloads.component';
import { jobStage } from '../../utils/chart-job.util';
import type { ChartCatalogEntry } from '../../../../data-access/chart/chart-remote-catalog.service';
import type { ChartImportJobVm } from '../../types/chart-vm';

const entry = (cellName: string, scale: number, status?: ChartCatalogEntry['status']): ChartCatalogEntry => ({
  id: `noaa-${cellName.toLowerCase()}`,
  providerId: 'noaa-enc',
  label: `${cellName} — Mohács`,
  format: 's57',
  scale,
  cellName,
  ...(status ? { status } : {}),
});

describe('downloadRows', () => {
  it('lists the most detailed charts first and joins installed cells by name, keeping their chart id', () => {
    const rows = downloadRows(
      [entry('US4CA1FU', 45000), entry('US5LGBCF', 12000), entry('US3CA52M', 250000, 'outdated')],
      [{ chartId: 'us5lgbcf', cellName: 'US5LGBCF', state: 'new-edition' }],
      '',
    );
    expect(rows.map((row) => [row.entry.cellName, row.state, row.installedAs])).toEqual([
      ['US5LGBCF', 'outdated', 'us5lgbcf'],
      ['US4CA1FU', 'new', null],
      ['US3CA52M', 'outdated', 'noaa-us3ca52m'],
    ]);
  });

  it('finds charts by any words of their name, without accents or capitals', () => {
    const entries = [entry('US4CA1FU', 45000), entry('US5LGBCF', 12000)];
    expect(downloadRows(entries, [], 'mohacs us4').map((row) => row.entry.cellName)).toEqual(['US4CA1FU']);
    expect(downloadRows(entries, [], 'vigo')).toEqual([]);
  });
});

describe('jobStage', () => {
  const job = (value: Partial<ChartImportJobVm>): ChartImportJobVm =>
    ({ id: 'j', kind: 'enc-download', chartId: 'c', label: 'C', status: 'running', ...value });

  it('gives the percentage only when the size is known', () => {
    expect(jobStage(job({ progress: { stage: 'downloading', done: 5, total: 20 } })))
      .toEqual({ key: 'chart.downloads.job_downloading_percent', params: { percent: 25 } });
    expect(jobStage(job({ progress: { stage: 'downloading', done: 5 } })).key).toBe('chart.downloads.job_downloading');
    expect(jobStage(job({ progress: { stage: 'converting' } })).key).toBe('chart.downloads.job_converting');
    expect(jobStage(job({ status: 'queued' })).key).toBe('chart.downloads.job_queued');
  });
});
