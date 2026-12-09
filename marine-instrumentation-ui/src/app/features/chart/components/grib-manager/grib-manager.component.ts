import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Output, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Observable } from 'rxjs';
import { ChartEngineApiService, type GribFile } from '../../../../data-access/chart/chart-engine-api.service';
import { ChartSettingsService } from '../../../../state/chart/chart-settings.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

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
    this.run(model, this.api.downloadGrib({ model, bbox: this.settings.snapshot.weatherBounds, hours: this.hours() }));
  }

  upload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) this.run('upload', this.api.importGrib(file));
  }

  remove(row: GribRowVm): void {
    this.api.deleteGrib(row.grib.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.load(); this.changed.emit(); },
      error: () => this.error.set('chart.grib.error_delete'),
    });
  }

  private run(kind: 'gfs' | 'gfswave' | 'upload', request: Observable<GribFile>): void {
    this.busy.set(kind);
    this.error.set(null);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.busy.set(null); this.load(); this.changed.emit(); },
      error: () => { this.busy.set(null); this.error.set(kind === 'upload' ? 'chart.grib.error_import' : 'chart.grib.error_download'); },
    });
  }
}
