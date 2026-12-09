import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Output, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpEventType } from '@angular/common/http';
import { switchMap, takeWhile, timer } from 'rxjs';
import { ChartEngineApiService, type GribFile } from '../../../../data-access/chart/chart-engine-api.service';
import { ChartSettingsService } from '../../../../state/chart/chart-settings.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

export interface GribProgress {
  stage: 'downloading' | 'uploading' | 'converting';
  /** Forecast steps (download) or bytes (upload) done out of total; 0 total = indeterminate. */
  done: number;
  total: number;
}

export interface GribRowVm {
  grib: GribFile;
  from: string;
  to: string;
  expired: boolean;
}

/** Newest first, with the forecast span and whether it has run out. */
export const gribRows = (gribs: GribFile[], now: number): GribRowVm[] =>
  gribs.map((grib) => ({
    grib,
    from: grib.frames[0]?.validTime ?? grib.expiresAt,
    to: grib.expiresAt,
    expired: Date.parse(grib.expiresAt) < now,
  }));

@Component({
  selector: 'app-grib-manager',
  standalone: true,
  imports: [DatePipe, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './grib-manager.component.html',
  styleUrls: ['./grib-manager.component.scss'],
})
export class GribManagerComponent {
  private readonly api = inject(ChartEngineApiService);
  private readonly settings = inject(ChartSettingsService);
  private readonly destroyRef = inject(DestroyRef);

  /** A GRIB was added or removed: forecast times have changed. */
  @Output() changed = new EventEmitter<void>();

  readonly rows = signal<GribRowVm[]>([]);
  readonly busy = signal<'gfs' | 'gfswave' | 'upload' | null>(null);
  readonly error = signal<string | null>(null);
  readonly progress = signal<GribProgress | null>(null);
  readonly hours = signal(48);
  readonly hourOptions = [24, 48, 72, 120];

  constructor() {
    this.load();
  }

  load(): void {
    this.api.listGribs().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ gribs }) => this.rows.set(gribRows(gribs, Date.now())),
      error: () => this.error.set('chart.grib.error_list'),
    });
  }

  setHours(event: Event): void {
    this.hours.set(Number((event.target as HTMLSelectElement).value));
  }

  download(model: 'gfs' | 'gfswave'): void {
    this.start(model);
    this.api.downloadGrib({ model, bbox: this.settings.snapshot.weatherBounds, hours: this.hours() }).pipe(
      switchMap((job) => timer(0, 1000).pipe(switchMap(() => this.api.getGribJob(job.id)))),
      takeWhile((job) => job.status === 'running', true),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: (job) => {
        if (job.status === 'running') this.progress.set({ stage: job.stage, done: job.done, total: job.total });
        else if (job.status === 'completed') this.finish();
        else this.fail('chart.grib.error_download');
      },
      error: () => this.fail('chart.grib.error_download'),
    });
  }

  upload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.start('upload');
    this.api.importGrib(file).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (httpEvent) => {
        if (httpEvent.type === HttpEventType.UploadProgress) {
          const total = httpEvent.total ?? 0;
          // Once every byte is sent the engine is converting with GDAL.
          this.progress.set(total > 0 && httpEvent.loaded >= total
            ? { stage: 'converting', done: 0, total: 0 }
            : { stage: 'uploading', done: httpEvent.loaded, total });
        } else if (httpEvent.type === HttpEventType.Response) {
          this.finish();
        }
      },
      error: () => this.fail('chart.grib.error_import'),
    });
  }

  percent(progress: GribProgress): number {
    return progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  }

  remove(row: GribRowVm): void {
    this.api.deleteGrib(row.grib.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.load(); this.changed.emit(); },
      error: () => this.error.set('chart.grib.error_delete'),
    });
  }

  private start(kind: 'gfs' | 'gfswave' | 'upload'): void {
    this.busy.set(kind);
    this.error.set(null);
    this.progress.set({ stage: kind === 'upload' ? 'uploading' : 'downloading', done: 0, total: 0 });
  }

  private finish(): void {
    this.busy.set(null);
    this.progress.set(null);
    this.load();
    this.changed.emit();
  }

  private fail(key: string): void {
    this.busy.set(null);
    this.progress.set(null);
    this.error.set(key);
  }
}
