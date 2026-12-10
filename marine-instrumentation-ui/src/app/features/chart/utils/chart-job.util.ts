import type { ChartImportJobVm } from '../types/chart-vm';

export const isJobActive = (job: ChartImportJobVm | undefined): boolean =>
  job?.status === 'queued' || job?.status === 'running';

/** The text key for what a job is doing, and its percentage when the size is known. */
export const jobStage = (job: ChartImportJobVm): { key: string; params: { percent: number } } => {
  const { stage, done, total } = job.progress ?? {};
  const percent = done !== undefined && total ? Math.min(100, Math.floor((done / total) * 100)) : null;
  const key = job.status === 'queued' ? 'queued'
    : job.status === 'failed' ? 'failed'
    : job.status === 'completed' ? 'completed'
    : stage === 'downloading' ? (percent === null ? 'downloading' : 'downloading_percent')
    : 'converting';
  return { key: `chart.downloads.job_${key}`, params: { percent: percent ?? 0 } };
};
