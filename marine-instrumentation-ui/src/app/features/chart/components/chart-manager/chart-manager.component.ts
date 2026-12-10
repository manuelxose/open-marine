import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import {
  ChartSourceCatalogComponent,
  type AreaSelectionMode,
} from '../chart-source-catalog/chart-source-catalog.component';
import { EnvironmentPanelComponent } from '../environment-panel/environment-panel.component';
import { ChartDownloadsComponent } from '../chart-downloads/chart-downloads.component';
import { ChartSettingsComponent } from '../../../settings/components/chart-settings/chart-settings.component';
import { toChartId, validateChartFile } from '../../utils/chart-import.util';
import { isJobActive, jobStage } from '../../utils/chart-job.util';
import type {
  ChartControlsVm,
  ChartImportJobVm,
  ChartImportKind,
  ChartImportRequestVm,
  ChartSourceOptionVm,
} from '../../types/chart-vm';
import {
  ChartEngineApiService,
  EngineDiagnostics,
  EngineStorageStatus,
} from '../../../../data-access/chart/chart-engine-api.service';
import type { AreaGeometry, ChartDownloadRequest } from '../../../../data-access/chart/chart-remote-catalog.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { LanguageService } from '../../../../core/services/language.service';

/** Registry ids of NOAA cells: `us5lgbcf` (imported) or `noaa-us5lgbcf` (downloaded). */
const DIAGNOSTICS_REFRESH_MS = 15_000;
const NOAA_CELL = /^(?:noaa-)?(us\d[a-z0-9]{5})$/i;
/** The other downloaded charts keep the catalogue id, which starts with its source. */
const DOWNLOADED_CHART = /^([a-z]+-ienc|noaa-ncds)-./;

/** Where to download a registered chart again, or null if it came from a file of the user. */
const downloadOrigin = (id: string): { providerId: string; chartId: string } | null => {
  const cell = NOAA_CELL.exec(id)?.[1];
  if (cell) return { providerId: 'noaa-enc', chartId: `noaa-${cell.toLowerCase()}` };
  const providerId = DOWNLOADED_CHART.exec(id)?.[1];
  return providerId ? { providerId, chartId: id } : null;
};

export type ManagerSection = 'active' | 'navigation' | 'environment' | 'offline' | 'diagnostics';

/** Chart management panel: which map is shown, its layers, offline charts and diagnostics. */
@Component({
  selector: 'app-chart-manager',
  standalone: true,
  imports: [
    CommonModule,
    AppIconComponent,
    ChartSourceCatalogComponent,
    ChartDownloadsComponent,
    ChartSettingsComponent,
    EnvironmentPanelComponent,
    TranslatePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chart-manager.component.html',
  styleUrl: './chart-manager.component.scss',
})
export class ChartManagerComponent implements OnChanges {
  private readonly language = inject(LanguageService);
  private readonly chartEngineApi = inject(ChartEngineApiService);
  private readonly elementRef = inject(ElementRef<HTMLElement>);

  @Input() open = false;
  @Input() vm: ChartControlsVm | null = null;
  @Input() startSection: ManagerSection = 'active';
  @Input() selectedPackageGeometry: AreaGeometry | null = null;
  @Input() viewBounds: [number, number, number, number] | null = null;

  @Output() close = new EventEmitter<void>();
  @Output() selectSource = new EventEmitter<ChartSourceOptionVm>();
  @Output() deleteChart = new EventEmitter<string>();
  @Output() refreshCatalog = new EventEmitter<void>();
  @Output() startEngine = new EventEmitter<void>();
  @Output() downloadChart = new EventEmitter<ChartDownloadRequest>();
  @Output() importChart = new EventEmitter<ChartImportRequestVm>();
  @Output() viewCoverage = new EventEmitter<[number, number, number, number]>();
  @Output() previewArea = new EventEmitter<[number, number, number, number]>();
  @Output() safetyDepthChange = new EventEmitter<number>();
  @Output() requestAreaSelection = new EventEmitter<AreaSelectionMode>();
  @Output() requestWeatherAreaSelection = new EventEmitter<'viewport' | 'rectangle' | 'polygon'>();
  @Output() selectPackage = new EventEmitter<
    import('../../../../data-access/chart/chart-remote-catalog.service').PackageManifest
  >();

  readonly section = signal<ManagerSection>('active');
  readonly diagnostics = signal<EngineDiagnostics | null>(null);
  readonly diagnosticsLoading = signal(false);
  readonly diagnosticsError = signal<string | null>(null);
  readonly copernicusSyncing = signal(false);
  /** What the report button did last: copied, or saved as a file where there is no clipboard. */
  readonly reportDone = signal<'Report copied' | 'Report saved as a file' | null>(null);
  /** Feeds behind Weather & sea, by the id the engine reports them under. */
  readonly feedLabels: Record<string, string> = {
    weather: 'Wind and forecast (Open-Meteo)',
    marine: 'Waves, currents and sea temperature',
    tides: 'Tide predictions (IHM / NOAA)',
  };
  readonly storage = signal<EngineStorageStatus | null>(null);
  readonly storageCleaning = signal(false);
  readonly storageError = signal<string | null>(null);
  readonly sections: { id: ManagerSection; label: string }[] = [
    { id: 'active', label: 'Base maps' },
    { id: 'navigation', label: 'Navigation' },
    { id: 'environment', label: 'Weather & sea' },
    { id: 'offline', label: 'Offline charts' },
    { id: 'diagnostics', label: 'Diagnostics' },
  ];

  readonly importOptions: {
    kind: ChartImportKind;
    title: string;
    accept: string;
    action: string;
  }[] = [
    { kind: 'mbtiles', title: 'MBTiles', accept: '.mbtiles', action: 'Import' },
    { kind: 'raster', title: 'GeoTIFF / KAP', accept: '.tif,.tiff,.kap', action: 'Convert' },
    { kind: 's57', title: 'Open S-57 (.000 or ZIP)', accept: '.000,.zip', action: 'Convert' },
  ];

  importId = '';
  importLabel = '';
  importError: string | null = null;
  importNotice: string | null = null;
  selectedFiles: Partial<Record<ChartImportKind, File>> = {};

  constructor() {
    // Diagnostics are a live view: refresh them while the tab is on screen.
    const timer = setInterval(() => {
      if (this.open && this.section() === 'diagnostics' && !document.hidden) this.loadDiagnostics(true);
    }, DIAGNOSTICS_REFRESH_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['open']?.currentValue === true || changes['startSection']) {
      this.section.set(this.startSection);
    }
    if (changes['open']?.currentValue === true && this.section() === 'diagnostics') {
      this.loadDiagnostics();
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open) this.close.emit();
  }

  @HostListener('document:pointerdown', ['$event'])
  onDocumentPointerDown(event: PointerEvent): void {
    if (this.open && !this.elementRef.nativeElement.contains(event.target as Node)) {
      this.close.emit();
    }
  }

  selectSection(section: ManagerSection): void {
    this.section.set(section);
    if (section === 'diagnostics') {
      this.loadDiagnostics();
    }
  }

  /** `background`: the periodic refresh, which leaves the messages on screen alone until it has an answer. */
  loadDiagnostics(background = false): void {
    if (!this.vm?.chartEngineOnline || this.diagnosticsLoading()) return;
    this.diagnosticsLoading.set(true);
    if (!background) {
      this.diagnosticsError.set(null);
      this.reportDone.set(null);
    }
    this.chartEngineApi.diagnostics().subscribe({
      next: (diagnostics) => {
        this.diagnostics.set(diagnostics);
        this.diagnosticsError.set(null);
        this.diagnosticsLoading.set(false);
      },
      error: () => {
        this.diagnosticsLoading.set(false);
        this.diagnosticsError.set('Provider diagnostics could not be loaded.');
      },
    });
    this.loadStorage();
  }

  loadStorage(): void {
    this.storageError.set(null);
    this.chartEngineApi.storageStatus().subscribe({
      next: (storage) => this.storage.set(storage),
      error: () => this.storageError.set('Storage usage could not be loaded.'),
    });
  }

  cleanStorage(): void {
    if (this.storageCleaning()) return;
    this.storageCleaning.set(true);
    this.storageError.set(null);
    this.chartEngineApi.pruneStorage().subscribe({
      next: (storage) => {
        this.storage.set(storage);
        this.storageCleaning.set(false);
      },
      error: () => {
        this.storageCleaning.set(false);
        this.storageError.set('Cache cleanup failed.');
      },
    });
  }

  formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / 1024 ** index).toFixed(index >= 3 ? 1 : 0)} ${units[index]}`;
  }

  runCopernicusSync(): void {
    if (this.copernicusSyncing()) return;
    this.copernicusSyncing.set(true);
    this.chartEngineApi.syncEnvironment().subscribe({
      next: (environmentSync) => {
        const current = this.diagnostics();
        if (current) this.diagnostics.set({ ...current, environmentSync });
        this.copernicusSyncing.set(false);
        this.refreshCatalog.emit();
      },
      error: () => {
        this.copernicusSyncing.set(false);
        this.diagnosticsError.set('Copernicus synchronization could not be started.');
        this.loadDiagnostics();
      },
    });
  }

  providers(diagnostics: EngineDiagnostics) {
    return [...diagnostics.xyzProviders, ...diagnostics.wmsProviders];
  }

  /** Header refresh: the catalogue, and the diagnostics when they are on screen. */
  refresh(): void {
    this.refreshCatalog.emit();
    if (this.section() === 'diagnostics') this.loadDiagnostics();
  }

  /** A feed or provider fails when its most recent attempt did. */
  feedState(feed: { lastSuccessAt?: string; lastErrorAt?: string }): 'available' | 'degraded' | 'not used yet' {
    if (!feed.lastSuccessAt && !feed.lastErrorAt) return 'not used yet';
    return feed.lastErrorAt && (!feed.lastSuccessAt || feed.lastErrorAt > feed.lastSuccessAt) ? 'degraded' : 'available';
  }

  formatUptime(seconds: number): string {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
  }

  /** Everything on this tab as text, to paste into a support request. */
  copyReport(): void {
    const report = JSON.stringify(
      { diagnostics: this.diagnostics(), storage: this.storage(), mapErrors: this.vm?.mapErrors ?? [] },
      null,
      2,
    );
    void (navigator.clipboard?.writeText(report) ?? Promise.reject(new Error('No clipboard'))).then(
      () => this.reportDone.set('Report copied'),
      () => {
        // No clipboard over plain http (the boat's own network) or without permission: hand it over as a file.
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([report], { type: 'application/json' }));
        link.download = `chart-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
        link.click();
        URL.revokeObjectURL(link.href);
        this.reportDone.set('Report saved as a file');
      },
    );
  }

  copernicusState(diagnostics: EngineDiagnostics): string {
    if (!diagnostics.environmentSync.enabled) return 'disabled';
    if (diagnostics.environmentSync.running) return 'synchronizing';
    if (diagnostics.environmentSync.lastError) return 'failed';
    return diagnostics.environmentSync.lastCompletedAt ? 'available' : 'pending';
  }

  baseSources(): ChartSourceOptionVm[] {
    return this.vm?.baseChartSources ?? [];
  }

  localSources(): ChartSourceOptionVm[] {
    return this.vm?.localChartSources ?? [];
  }

  activeSource(): ChartSourceOptionVm | null {
    return this.vm?.chartSources.find((source) => source.id === this.vm?.sourceId) ?? null;
  }

  readonly isJobActive = isJobActive;
  readonly jobStage = jobStage;

  canDownload(source: ChartSourceOptionVm): boolean {
    return downloadOrigin(source.id) !== null;
  }

  openLocalChart(chartId: string): void {
    const source = this.localSources().find(({ id }) => id === chartId);
    if (source) this.selectSource.emit(source);
  }

  /** The latest download or import of this chart, if any. */
  jobFor(source: ChartSourceOptionVm): ChartImportJobVm | undefined {
    return this.vm?.chartJobs.find((job) => job.chartId === source.id);
  }

  /** A chart whose file is gone: catalogue charts are downloaded again, the rest need the user's file. */
  restore(source: ChartSourceOptionVm): void {
    const origin = downloadOrigin(source.id);
    if (origin) {
      this.downloadChart.emit({ ...origin, id: source.id, label: source.label });
      return;
    }
    this.importId = source.id;
    this.importLabel = source.label;
    this.selectSection('offline');
  }

  sourceMeta(source: ChartSourceOptionVm): string {
    return `${this.language.translate(source.offline ? 'Offline' : source.category === 'base' ? 'Online' : 'Local')} · ${this.language.translate(source.kind)}`;
  }

  selectedFileName(kind: ChartImportKind): string {
    return this.selectedFiles[kind]?.name ?? 'No file selected';
  }

  onLabelInput(value: string): void {
    this.importLabel = value;
    if (!this.importId) {
      this.importId = toChartId(value);
    }
  }

  onFileSelected(kind: ChartImportKind, event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    this.importError = null;
    this.importNotice = null;
    if (!file) {
      return;
    }
    const validationError = validateChartFile(kind, file);
    if (validationError) {
      this.importError = validationError;
      input!.value = '';
      return;
    }
    this.selectedFiles = { ...this.selectedFiles, [kind]: file };
    if (!this.importLabel) {
      this.importLabel = file.name.replace(/\.[^.]+$/, '');
    }
    if (!this.importId) {
      this.importId = toChartId(this.importLabel);
    }
  }

  submitImport(kind: ChartImportKind): void {
    this.importNotice = null;
    if (!this.vm?.chartEngineOnline) {
      this.importError = 'Chart engine is offline.';
      return;
    }
    const file = this.selectedFiles[kind];
    const label = this.importLabel.trim();
    const id = toChartId(this.importId || label);
    if (!file || !label || !id) {
      this.importError = 'Select a file and provide a chart label and id.';
      return;
    }
    if (id.length < 2) {
      this.importError = 'Chart id must be at least 2 characters.';
      return;
    }
    const validationError = validateChartFile(kind, file);
    if (validationError) {
      this.importError = validationError;
      return;
    }
    this.importError = null;
    this.importChart.emit({
      kind,
      file,
      id,
      label,
    });
    this.importNotice = this.language.translate('Import queued for "{label}". Track it under Jobs.', { label });
    this.selectedFiles = { ...this.selectedFiles, [kind]: undefined } as Partial<
      Record<ChartImportKind, File>
    >;
  }
}
