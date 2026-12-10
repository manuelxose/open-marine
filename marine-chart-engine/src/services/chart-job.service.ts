import crypto from 'node:crypto';
import type { ChartImportKind, ChartJob, ChartJobProgress, LocalChartSource } from '../types/chart-source.types.js';

export interface JobContext {
  /** Aborted when the user cancels. */
  signal: AbortSignal;
  report(progress: ChartJobProgress): void;
}

type JobTask = (context: JobContext) => Promise<LocalChartSource>;

const MAX_FINISHED_JOBS = 200;

/** Runs chart work one job at a time, so a Raspberry is never converting several charts at once. */
export class ChartJobService {
  private readonly jobs = new Map<string, ChartJob>();
  private readonly controllers = new Map<string, AbortController>();
  // Area downloads take hours of waiting and no computing: they have their own queue.
  private readonly queues = { areas: Promise.resolve(), charts: Promise.resolve() };

  enqueue(kind: ChartImportKind, chartId: string, label: string, task: JobTask): ChartJob {
    const now = new Date().toISOString();
    const job: ChartJob = {
      id: crypto.randomUUID(),
      kind,
      status: 'queued',
      chartId,
      label,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(job.id, job);
    this.controllers.set(job.id, new AbortController());

    const queue = kind === 'area-download' ? 'areas' : 'charts';
    this.queues[queue] = this.queues[queue].then(() => this.run(job.id, task));
    return job;
  }

  get(jobId: string): ChartJob | null {
    return this.jobs.get(jobId) ?? null;
  }

  /** Newest first. */
  list(): ChartJob[] {
    return [...this.jobs.values()].reverse();
  }

  /** The job of a chart that is waiting or running, if any. */
  active(chartId: string): ChartJob | null {
    return this.list().find((job) => job.chartId === chartId && this.controllers.has(job.id)) ?? null;
  }

  /** Cancels the download of a chart. Imports are short and go on to the end. */
  cancel(chartId: string): boolean {
    const job = this.active(chartId);
    if (!job || !job.kind.endsWith('-download')) return false;
    this.controllers.get(job.id)!.abort();
    if (job.status === 'queued') this.finish(job.id, { status: 'failed', error: 'Download cancelled' });
    return true;
  }

  private async run(jobId: string, task: JobTask): Promise<void> {
    const signal = this.controllers.get(jobId)?.signal;
    if (!signal) return; // cancelled while it waited
    this.patch(jobId, { status: 'running' });
    try {
      const result = await task({ signal, report: (progress) => this.patch(jobId, { progress }) });
      this.finish(jobId, { status: 'completed', result });
    } catch (error) {
      this.finish(jobId, {
        status: 'failed',
        error: signal.aborted ? 'Download cancelled' : error instanceof Error ? error.message : String(error),
      });
    }
  }

  private finish(jobId: string, patch: Partial<ChartJob>): void {
    this.patch(jobId, patch);
    this.controllers.delete(jobId);
    const finished = [...this.jobs.keys()].filter((id) => !this.controllers.has(id));
    for (const id of finished.slice(0, -MAX_FINISHED_JOBS)) this.jobs.delete(id);
  }

  private patch(jobId: string, patch: Partial<ChartJob>): void {
    const current = this.jobs.get(jobId);
    if (!current) {
      return;
    }
    this.jobs.set(jobId, {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  }
}
