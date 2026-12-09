import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { catchError, filter, forkJoin, interval, of, switchMap, take, timeout } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  ChartRemoteCatalogService,
  type ChartCatalogEntry,
} from '../../../../data-access/chart/chart-remote-catalog.service';
import { ChartEngineApiService, type EncCellUpdate } from '../../../../data-access/chart/chart-engine-api.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

export interface NoaaCellVm {
  entry: ChartCatalogEntry;
  /** Local chart id when the cell is already installed (re-downloading replaces it). */
  installedAs: string | null;
  state: EncCellUpdate['state'] | 'installed' | 'not-installed';
}

const MAX_CELLS = 40;

/** Joins the NOAA catalogue for the view with what is installed: by cell name, then by download record. */
export const noaaCellsVm = (entries: ChartCatalogEntry[], updates: EncCellUpdate[]): NoaaCellVm[] => {
  const byCell = new Map(updates.map((update) => [update.cellName.toUpperCase(), update]));
  return [...entries]
    .sort((a, b) => (a.scale ?? Infinity) - (b.scale ?? Infinity))
    .slice(0, MAX_CELLS)
    .map((entry) => {
      const update = entry.cellName ? byCell.get(entry.cellName.toUpperCase()) : undefined;
      if (update) return { entry, installedAs: update.chartId, state: update.state };
      return entry.status === 'installed' || entry.status === 'outdated'
        ? { entry, installedAs: entry.id, state: 'installed' }
        : { entry, installedAs: null, state: 'not-installed' };
    });
};

@Component({
  selector: 'app-noaa-enc-cells',
  standalone: true,
  imports: [DecimalPipe, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './noaa-enc-cells.component.html',
  styleUrls: ['./noaa-enc-cells.component.scss'],
})
export class NoaaEncCellsComponent {
  private readonly catalog = inject(ChartRemoteCatalogService);
  private readonly api = inject(ChartEngineApiService);
  private readonly destroyRef = inject(DestroyRef);

  /** Current map view [west, south, east, north]. */
  @Input() viewBounds: [number, number, number, number] | null = null;
  @Output() installed = new EventEmitter<void>();

  readonly cells = signal<NoaaCellVm[] | null>(null);
  /** Cells the catalogue has for the view; more than listed means "zoom in". */
  readonly total = signal(0);
  readonly searching = signal(false);
  readonly error = signal<string | null>(null);
  /** Cell id → download state while a job runs. */
  readonly jobs = signal<Record<string, 'running' | 'failed'>>({});

  find(): void {
    if (!this.viewBounds) return;
    this.searching.set(true);
    this.error.set(null);
    forkJoin([
      this.catalog.listCharts('noaa-enc', this.viewBounds),
      this.api.encUpdates().pipe(catchError(() => of({ catalogAvailable: false, cells: [] }))),
    ]).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ([entries, updates]) => {
        this.cells.set(noaaCellsVm(entries, updates.cells));
        this.total.set(entries.length);
        this.searching.set(false);
      },
      error: () => {
        this.error.set('chart.noaa.error_catalog');
        this.searching.set(false);
      },
    });
  }

  download(cell: NoaaCellVm): void {
    const id = cell.entry.id;
    this.jobs.update((jobs) => ({ ...jobs, [id]: 'running' }));
    this.catalog.downloadChart({
      providerId: 'noaa-enc',
      chartId: id,
      id: cell.installedAs ?? id,
      label: cell.entry.label,
    }).pipe(
      // Download + GDAL/tippecanoe conversion: poll the job, give up after 30 min.
      switchMap((job) => interval(2_000).pipe(
        switchMap(() => this.catalog.getJob(job.id)),
        filter((state) => state.status === 'completed' || state.status === 'failed'),
        take(1),
        timeout(30 * 60_000),
      )),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: (job) => {
        if (job.status === 'failed') {
          this.jobs.update((jobs) => ({ ...jobs, [id]: 'failed' }));
          return;
        }
        this.jobs.update((jobs) => Object.fromEntries(Object.entries(jobs).filter(([key]) => key !== id)));
        this.installed.emit();
        this.find();
      },
      error: () => this.jobs.update((jobs) => ({ ...jobs, [id]: 'failed' })),
    });
  }
}
