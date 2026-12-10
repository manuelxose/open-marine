import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, combineLatest, debounceTime, forkJoin, map, of, startWith, switchMap } from 'rxjs';
import { ChartCatalogService } from '../../../../data-access/chart/chart-catalog.service';
import { ChartEngineApiService, type EncCellUpdate } from '../../../../data-access/chart/chart-engine-api.service';
import {
  ChartRemoteCatalogService,
  type ChartCatalogEntry,
  type ChartCatalogSource,
} from '../../../../data-access/chart/chart-remote-catalog.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import type { ChartImportJobVm } from '../../types/chart-vm';
import { toChartId } from '../../utils/chart-import.util';
import { isJobActive, jobStage } from '../../utils/chart-job.util';

type Bounds = [number, number, number, number];

export interface ChartDownloadRow {
  entry: ChartCatalogEntry;
  /** Id of the installed chart, which a new download replaces. */
  installedAs: string | null;
  state: 'new' | 'installed' | 'outdated';
}

const MAX_ROWS = 40;
/** The limit of the engine for one area. */
const MAX_AREA_TILES = 250_000;

const UPDATE_STATES: Record<EncCellUpdate['state'], ChartDownloadRow['state']> = {
  current: 'installed',
  'update-available': 'outdated',
  'new-edition': 'outdated',
  'not-in-catalog': 'installed',
  unknown: 'installed',
};

/** Catalogue entries that match every word of `query`, most detailed first, with what is installed of them. */
export const downloadRows = (entries: ChartCatalogEntry[], updates: EncCellUpdate[], query: string): ChartDownloadRow[] => {
  const normalize = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const byCell = new Map(updates.map((update) => [update.cellName.toUpperCase(), update]));
  return entries
    .filter((entry) => {
      const text = normalize(`${entry.label} ${entry.cellName ?? ''}`);
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => (a.scale ?? Infinity) - (b.scale ?? Infinity) || a.label.localeCompare(b.label))
    .map((entry) => {
      const update = entry.cellName ? byCell.get(entry.cellName.toUpperCase()) : undefined;
      if (update) return { entry, installedAs: update.chartId, state: UPDATE_STATES[update.state] };
      return entry.status === 'installed' || entry.status === 'outdated'
        ? { entry, installedAs: entry.id, state: entry.status }
        : { entry, installedAs: null, state: 'new' };
    });
};

/** Charts the engine can download, one by one, for use without Internet. */
@Component({
  selector: 'app-chart-downloads',
  standalone: true,
  imports: [DatePipe, DecimalPipe, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chart-downloads.component.html',
  styleUrl: './chart-downloads.component.scss',
})
export class ChartDownloadsComponent {
  private readonly charts = inject(ChartCatalogService);
  private readonly remote = inject(ChartRemoteCatalogService);
  private readonly api = inject(ChartEngineApiService);

  /** Current map view [west, south, east, north]. */
  readonly viewBounds = input<Bounds | null>(null);
  readonly jobs = input<ChartImportJobVm[]>([]);
  readonly viewCoverage = output<Bounds>();
  readonly openChart = output<string>();

  readonly isJobActive = isJobActive;
  readonly jobStage = jobStage;
  readonly providerId = signal('');
  readonly query = signal('');
  readonly onlyInView = signal(true);
  readonly areaMaxZoom = signal(12);

  private readonly sources = toSignal(this.charts.online$.pipe(
    switchMap((online) => online ? this.remote.listSources().pipe(catchError(() => EMPTY)) : of([])),
  ), { initialValue: [] as ChartCatalogSource[] });
  private readonly downloadable = computed(() =>
    this.sources().filter((source) => source.enabled && source.availability === 'offline-capable'));
  readonly chartSources = computed(() => this.downloadable().filter((source) => !isTileSource(source)));
  readonly tileSources = computed(() => this.downloadable().filter(isTileSource));
  readonly provider = computed(() => this.downloadable().find(({ id }) => id === this.providerId()) ?? null);
  readonly isArea = computed(() => {
    const provider = this.provider();
    return provider !== null && isTileSource(provider);
  });

  private readonly listing = toSignal(combineLatest([
    toObservable(computed(() => {
      const provider = this.provider();
      return provider && !isTileSource(provider)
        ? { id: provider.id, bounds: this.onlyInView() ? this.viewBounds() : null }
        : null;
    })),
    // A finished download or a deleted chart changes what is installed.
    this.charts.charts$,
  ]).pipe(
    debounceTime(300),
    switchMap(([request]) => {
      if (!request) return of(null);
      return forkJoin([
        this.remote.listCharts(request.id, request.bounds ?? undefined),
        request.id === 'noaa-enc'
          ? this.api.encUpdates().pipe(map(({ cells }) => cells), catchError(() => of([])))
          : of([]),
      ]).pipe(
        map(([entries, updates]) => ({ providerId: request.id, entries, updates, failed: false })),
        catchError(() => of({ providerId: request.id, entries: [], updates: [], failed: true })),
      );
    }),
  ), { initialValue: null });
  /** The list of the chosen source, or null while it loads. */
  readonly catalog = computed(() => {
    const listing = this.listing();
    return listing?.providerId === this.providerId() ? listing : null;
  });
  readonly matches = computed(() => {
    const catalog = this.catalog();
    return catalog ? downloadRows(catalog.entries, catalog.updates, this.query()) : [];
  });
  readonly rows = computed(() => this.matches().slice(0, MAX_ROWS));
  /** The inland sources do not publish where each chart is, so the view cannot filter them. */
  readonly hasBounds = computed(() => this.providerId().startsWith('noaa-'));

  readonly areaZooms = computed(() => {
    const provider = this.provider();
    const first = Math.max(8, provider?.minZoom ?? 0);
    return Array.from({ length: Math.max(0, Math.min(16, provider?.maxZoom ?? 16) - first + 1) }, (_, index) => first + index);
  });
  private readonly area = computed(() => {
    const provider = this.provider();
    const bbox = this.viewBounds();
    return provider && bbox && isTileSource(provider)
      ? { bbox, minZoom: provider.minZoom ?? 0, maxZoom: this.areaMaxZoom() }
      : null;
  });
  readonly estimate = toSignal(toObservable(this.area).pipe(
    debounceTime(300),
    switchMap((area) => area
      ? this.remote.estimateDownload(area).pipe(catchError(() => of(null)), startWith(null))
      : of(null)),
  ), { initialValue: null });
  readonly areaTooLarge = computed(() => (this.estimate()?.totalTiles ?? 0) > MAX_AREA_TILES);

  jobFor(chartId: string): ChartImportJobVm | undefined {
    return this.jobs().find((job) => job.chartId === chartId);
  }

  download({ entry, installedAs }: ChartDownloadRow): void {
    this.charts.downloadChart({
      providerId: entry.providerId,
      chartId: entry.id,
      id: installedAs ?? entry.id,
      label: entry.label,
    });
  }

  downloadArea(): void {
    const area = this.area();
    const provider = this.provider();
    if (!area || !provider) return;
    const [west, south, east, north] = area.bbox;
    const latitude = (south + north) / 2;
    const longitude = (west + east) / 2;
    const place = `${Math.abs(latitude).toFixed(2)}${latitude < 0 ? 'S' : 'N'} ${Math.abs(longitude).toFixed(2)}${longitude < 0 ? 'W' : 'E'}`;
    this.charts.downloadArea({
      ...area,
      id: toChartId(`${provider.id} ${place} z${area.maxZoom}`),
      label: `${provider.name} · ${place}`,
      providerId: provider.id,
    });
  }

  cancel(chartId: string): void {
    this.charts.cancelDownload(chartId);
  }
}

/** Served as map tiles: what is saved is an area, not a chart. */
function isTileSource(source: ChartCatalogSource): boolean {
  return source.kind !== 'enc-s57' && source.kind !== 'raster';
}
