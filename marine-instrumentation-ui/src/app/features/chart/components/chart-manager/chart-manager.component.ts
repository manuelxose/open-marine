import {
  ChangeDetectionStrategy,
  Component,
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
import { NoaaEncCellsComponent } from '../noaa-enc-cells/noaa-enc-cells.component';
import { ChartSettingsComponent } from '../../../settings/components/chart-settings/chart-settings.component';
import { toChartId, validateChartFile } from '../../utils/chart-import.util';
import type {
  ChartControlsVm,
  ChartImportKind,
  ChartImportRequestVm,
  ChartSourceOptionVm,
} from '../../types/chart-vm';
import {
  ChartEngineApiService,
  EngineDiagnostics,
  EngineStorageStatus,
} from '../../../../data-access/chart/chart-engine-api.service';
import type { AreaGeometry } from '../../../../data-access/chart/chart-remote-catalog.service';

export type ManagerSection = 'active' | 'navigation' | 'environment' | 'offline' | 'diagnostics';

/**
 * Consolidated chart management modal. Opens over the map as a wide dialog with a
 * side navigation: Active (choose displayed map/chart), Download (remote catalog),
 * Import (upload local charts). Styled with the map overlay / Glass Bridge tokens.
 */
@Component({
  selector: 'app-chart-manager',
  standalone: true,
  imports: [
    CommonModule,
    AppIconComponent,
    ChartSourceCatalogComponent,
    NoaaEncCellsComponent,
    ChartSettingsComponent,
    EnvironmentPanelComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chart-manager.component.html',
  styleUrl: './chart-manager.component.scss',
})
export class ChartManagerComponent implements OnChanges {
  private readonly chartEngineApi = inject(ChartEngineApiService);
  private readonly elementRef = inject(ElementRef<HTMLElement>);

  @Input() open = false;
  @Input() vm: ChartControlsVm | null = null;
  @Input() startSection: ManagerSection = 'active';
  @Input() selectedPackageGeometry: AreaGeometry | null = null;
  @Input() viewBounds: [number, number, number, number] | null = null;

  @Output() close = new EventEmitter<void>();
  @Output() selectSource = new EventEmitter<string>();
  @Output() deleteChart = new EventEmitter<string>();
  @Output() refreshCatalog = new EventEmitter<void>();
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
  readonly storage = signal<EngineStorageStatus | null>(null);
  readonly storageCleaning = signal(false);
  readonly storageError = signal<string | null>(null);
  readonly sections: {
    id: ManagerSection;
    label: string;
    icon: 'layers' | 'download' | 'plus' | 'compass' | 'sun' | 'activity';
  }[] = [
    { id: 'active', label: 'Base maps', icon: 'layers' },
    { id: 'navigation', label: 'Navigation', icon: 'compass' },
    { id: 'environment', label: 'Weather & sea', icon: 'sun' },
    { id: 'offline', label: 'Offline charts', icon: 'download' },
    { id: 'diagnostics', label: 'Diagnostics', icon: 'activity' },
  ];

  readonly importOptions: {
    kind: ChartImportKind;
    title: string;
    accept: string;
    action: string;
  }[] = [
    { kind: 'mbtiles', title: 'MBTiles', accept: '.mbtiles', action: 'Import' },
    { kind: 'raster', title: 'GeoTIFF / KAP', accept: '.tif,.tiff,.kap', action: 'Convert' },
    { kind: 's57', title: 'Open S-57 .000', accept: '.000', action: 'Convert' },
  ];

  importId = '';
  importLabel = '';
  importChartKind: 'raster' | 'vector' = 'raster';
  importError: string | null = null;
  importNotice: string | null = null;
  selectedFiles: Partial<Record<ChartImportKind, File>> = {};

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

  loadDiagnostics(): void {
    if (!this.vm?.chartEngineOnline || this.diagnosticsLoading()) return;
    this.diagnosticsLoading.set(true);
    this.diagnosticsError.set(null);
    this.chartEngineApi.diagnostics().subscribe({
      next: (diagnostics) => {
        this.diagnostics.set(diagnostics);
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

  sourceMeta(source: ChartSourceOptionVm): string {
    return `${source.offline ? 'Offline' : source.category === 'base' ? 'Online' : 'Local'} · ${source.kind}`;
  }

  trackSource(_index: number, source: ChartSourceOptionVm): string {
    return source.id;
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
      ...(kind === 'mbtiles' ? { chartKind: this.importChartKind } : {}),
    });
    this.importNotice = `Import queued for "${label}". Track it under Jobs.`;
    this.selectedFiles = { ...this.selectedFiles, [kind]: undefined } as Partial<
      Record<ChartImportKind, File>
    >;
  }
}
