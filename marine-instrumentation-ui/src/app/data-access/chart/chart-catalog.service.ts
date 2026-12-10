import { Injectable, NgZone, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { BehaviorSubject, EMPTY, type Observable, type Subscription, catchError, lastValueFrom, map, of, switchMap, takeWhile, tap } from 'rxjs';
import {
  ChartEngineApiService,
  type EngineChartImportKind,
  type EngineChartJob,
  type EngineChartSource,
} from './chart-engine-api.service';
import { ChartRemoteCatalogService, type AreaDownloadRequest, type ChartDownloadRequest } from './chart-remote-catalog.service';
import { outsideZoneTicker } from '../../shared/rxjs/outside-zone-ticker';
import { LanguageService } from '../../core/services/language.service';

export type ChartEngineConnectionStatus = 'unknown' | 'checking' | 'starting' | 'online' | 'offline' | 'error';

const isActive = (job: EngineChartJob): boolean => job.status === 'queued' || job.status === 'running';

@Injectable({ providedIn: 'root' })
export class ChartCatalogService {
  private readonly language = inject(LanguageService);
  private readonly api = inject(ChartEngineApiService);
  private readonly remote = inject(ChartRemoteCatalogService);
  private readonly zone = inject(NgZone);
  private readonly chartsSubject = new BehaviorSubject<EngineChartSource[]>([]);
  private readonly onlineSubject = new BehaviorSubject<boolean>(false);
  private readonly statusSubject = new BehaviorSubject<ChartEngineConnectionStatus>('unknown');
  private readonly messageSubject = new BehaviorSubject<string>('Chart engine status unknown. Refresh when needed.');
  private readonly jobsSubject = new BehaviorSubject<EngineChartJob[]>([]);
  private starting: Promise<boolean> | null = null;
  private jobWatch: Subscription | null = null;
  /** Requests the engine never accepted, so it does not list them. */
  private rejected: EngineChartJob[] = [];

  readonly charts$ = this.chartsSubject.asObservable();
  readonly online$ = this.onlineSubject.asObservable();
  readonly status$ = this.statusSubject.asObservable();
  readonly message$ = this.messageSubject.asObservable();
  readonly jobs$ = this.jobsSubject.asObservable();

  /** Resolves to whether the engine answered. */
  refresh(): Promise<boolean> {
    this.statusSubject.next('checking');
    this.messageSubject.next('Checking chart engine...');
    return lastValueFrom(this.api.listCharts().pipe(
      map(({ charts }) => {
        this.chartsSubject.next(charts);
        this.onlineSubject.next(true);
        this.statusSubject.next('online');
        this.messageSubject.next('Chart engine online.');
        // Also picks up the downloads that were running when the page was reloaded.
        this.watchJobs();
        return true;
      }),
      catchError((error) => {
        const normalized = this.normalizeError(error);
        this.onlineSubject.next(false);
        this.statusSubject.next(normalized.status);
        this.messageSubject.next(normalized.message);
        this.chartsSubject.next([]);
        return of(false);
      }),
    ));
  }

  /** Starts the engine through the server of this UI; a second call joins the start under way. */
  startEngine(): Promise<boolean> {
    this.statusSubject.next('starting');
    this.messageSubject.next('Starting the chart server…');
    this.starting ??= lastValueFrom(this.api.startEngine().pipe(
      switchMap(() => this.refresh()),
      catchError((error: HttpErrorResponse) => {
        this.statusSubject.next('offline');
        this.messageSubject.next(error.error?.message ?? 'The chart server could not be started from here. On Raspberry run: sudo systemctl start omi-charts. In development run: npm run start:charts.');
        return of(false);
      }),
    )).finally(() => { this.starting = null; });
    return this.starting;
  }

  /** For a chart that needs the engine: true once it runs, starting it if necessary. */
  async ensureOnline(): Promise<boolean> {
    if (this.onlineSubject.value) return true;
    return this.starting ?? (await this.refresh() || this.startEngine());
  }

  importChart(request: {
    kind: EngineChartImportKind;
    file: File;
    id: string;
    label: string;
  }): void {
    this.statusSubject.next('checking');
    this.messageSubject.next('Uploading chart package...');
    this.trackJob(this.api.importChart(request.kind, request), request);
  }

  /** Downloads a catalogue chart; under the id of an installed one, it replaces it. */
  downloadChart(request: ChartDownloadRequest): void {
    this.trackJob(this.remote.downloadChart(request), { ...request, kind: 'enc-download' });
  }

  /** Saves the tiles of an area for use without Internet. */
  downloadArea(request: AreaDownloadRequest): void {
    this.trackJob(this.remote.downloadArea(request), { ...request, kind: 'area-download' });
  }

  cancelDownload(chartId: string): void {
    this.remote.cancelDownload(chartId).pipe(catchError(() => EMPTY)).subscribe(() => this.watchJobs());
  }

  private trackJob(job$: Observable<EngineChartJob>, request: { kind: string; id: string; label: string }): void {
    job$.pipe(
      tap((job) => {
        this.onlineSubject.next(true);
        this.statusSubject.next('online');
        this.messageSubject.next('Import job queued.');
        this.setJobs([job, ...this.jobsSubject.value.filter(({ id }) => id !== job.id)]);
        this.watchJobs();
      }),
      catchError((error) => {
        const normalized = this.normalizeError(error);
        this.onlineSubject.next(normalized.status !== 'offline' ? this.onlineSubject.value : false);
        this.statusSubject.next(normalized.status);
        this.messageSubject.next(normalized.message);
        this.rejected = [{
          id: `failed-${Date.now()}`,
          kind: request.kind,
          status: 'failed',
          chartId: request.id,
          label: request.label,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          error: normalized.message,
        }, ...this.rejected];
        this.setJobs(this.jobsSubject.value);
        return EMPTY;
      }),
    ).subscribe();
  }

  deleteChart(chartId: string): void {
    this.api.deleteChart(chartId).pipe(
      tap(() => void this.refresh()),
      catchError(() => EMPTY),
    ).subscribe();
  }

  /** Follows the engine's jobs until none is left waiting or running. */
  private watchJobs(): void {
    // A new watch drops the answer on its way, which may not know the job just added.
    this.jobWatch?.unsubscribe();
    this.jobWatch = outsideZoneTicker(this.zone, 1500).pipe(
      switchMap(() => this.api.listJobs().pipe(catchError(() => EMPTY))),
      tap((jobs) => {
        const active = new Set(this.jobsSubject.value.filter(isActive).map(({ id }) => id));
        this.setJobs(jobs);
        const finished = jobs.filter((job) => active.has(job.id) && !isActive(job));
        if (finished.some(({ status }) => status === 'completed')) {
          void this.refresh().then(() => this.messageSubject.next('Chart import completed.'));
        }
      }),
      takeWhile((jobs) => jobs.some(isActive)),
    ).subscribe();
  }

  private setJobs(jobs: EngineChartJob[]): void {
    this.jobsSubject.next([...this.rejected, ...jobs.filter((job) => !this.rejected.includes(job))]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  }

  private normalizeError(error: unknown): { status: ChartEngineConnectionStatus; message: string } {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) {
        return {
          status: 'offline',
          message: 'The chart server is stopped. Start it here, or pick a chart and it starts by itself.',
        };
      }
      const body = typeof error.error === 'object' && error.error !== null
        ? error.error as { error?: string; message?: string }
        : {};
      const code = body.error ?? 'chart_engine_error';
      if (code === 'missing_external_tool') {
        return { status: 'error', message: body.message ?? 'GeoTIFF and KAP charts need GDAL on the computer of the chart server.' };
      }
      if (code === 'unsupported_format') {
        return { status: 'error', message: body.message ?? 'Unsupported chart format.' };
      }
      return { status: 'error', message: body.message ?? this.language.translate('Chart engine request failed ({status}).', { status: error.status }) };
    }
    return { status: 'error', message: error instanceof Error ? error.message : 'Chart engine request failed.' };
  }
}
