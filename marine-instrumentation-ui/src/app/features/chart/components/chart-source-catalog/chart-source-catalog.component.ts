import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  ChartRemoteCatalogService,
  type AreaGeometry,
  type AreaSearchResult,
  type ChartCatalogSource,
  type ChartInstallationDiagnostics,
  type PackageManifest,
  type PackagePlan,
} from '../../../../data-access/chart/chart-remote-catalog.service';
import type { EngineChartSource } from '../../../../data-access/chart/chart-engine-api.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

export type AreaSelectionMode = 'rectangle' | 'polygon' | 'viewport';

const RIA_VIGO_GEOMETRY: AreaGeometry = {
  type: 'Polygon',
  coordinates: [[
    [-9.05, 42.05],
    [-8.4, 42.05],
    [-8.4, 42.4],
    [-9.05, 42.4],
    [-9.05, 42.05],
  ]],
};

@Component({
  selector: 'app-chart-source-catalog',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chart-source-catalog.component.html',
  styleUrl: './chart-source-catalog.component.scss',
})
export class ChartSourceCatalogComponent implements OnChanges {
  private readonly catalog = inject(ChartRemoteCatalogService);

  @Input() selectedGeometry: AreaGeometry | null = null;
  @Output() requestAreaSelection = new EventEmitter<AreaSelectionMode>();
  @Output() viewArea = new EventEmitter<[number, number, number, number]>();
  @Output() previewArea = new EventEmitter<[number, number, number, number]>();
  @Output() packageChanged = new EventEmitter<void>();
  @Output() selectPackage = new EventEmitter<PackageManifest>();

  readonly mode = signal<'search' | 'coordinates'>('search');
  readonly geometry = signal<AreaGeometry | null>(null);
  readonly areaLabel = signal('Selected area');
  readonly searchResults = signal<AreaSearchResult[]>([]);
  readonly searching = signal(false);
  readonly planning = signal(false);
  readonly creating = signal(false);
  readonly plan = signal<PackagePlan | null>(null);
  readonly packages = signal<PackageManifest[]>([]);
  readonly sources = signal<ChartCatalogSource[]>([]);
  readonly installation = signal<ChartInstallationDiagnostics | null>(null);
  readonly localCharts = signal<EngineChartSource[]>([]);
  readonly error = signal<string | null>(null);

  searchQuery = '';
  packageName = 'Ría de Vigo';
  profile: 'recommended' | 'custom' = 'recommended';
  storageBudgetGb = 5;
  marginNm = 0;
  west = -9.05;
  south = 42.05;
  east = -8.4;
  north = 42.4;
  private geometryWithoutMargin: AreaGeometry | null = null;
  attachSelections: Record<string, string> = {};

  constructor() {
    this.loadPackages();
    this.catalog.listSources().subscribe({ next: (sources) => this.sources.set(sources), error: () => {} });
    this.catalog.installationDiagnostics().subscribe({ next: (diagnostic) => this.installation.set(diagnostic), error: () => {} });
    this.loadLocalCharts();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['selectedGeometry'] && this.selectedGeometry) {
      this.setGeometry(this.selectedGeometry, 'Drawn area');
    }
  }

  search(): void {
    const query = this.searchQuery.trim();
    if (query.length < 2 || this.searching()) return;
    this.searching.set(true);
    this.error.set(null);
    this.catalog.searchAreas(query).subscribe({
      next: (results) => {
        this.searchResults.set(results);
        this.searching.set(false);
        if (results.length === 0) this.error.set('No Spanish places matched this search.');
      },
      error: (error) => {
        this.searching.set(false);
        this.error.set(this.message(error, 'CartoCiudad search is temporarily unavailable.'));
      },
    });
  }

  selectSearchResult(result: AreaSearchResult): void {
    this.packageName = result.label.split(',')[0]?.trim() || result.label;
    this.setGeometry(result.geometry, result.label);
    this.previewArea.emit(result.bounds);
  }

  useVigoPreset(): void {
    this.packageName = 'Ría de Vigo';
    this.setGeometry(RIA_VIGO_GEOMETRY, 'Ría de Vigo and approaches');
    this.previewArea.emit([-9.05, 42.05, -8.4, 42.4]);
  }

  applyCoordinates(): void {
    if (![this.west, this.south, this.east, this.north].every(Number.isFinite)
      || this.south >= this.north || this.west === this.east) {
      this.error.set('Enter valid west, south, east and north coordinates.');
      return;
    }
    this.setGeometry(rectangle([this.west, this.south, this.east, this.north]), 'Coordinate area');
  }

  applyMargin(): void {
    if (!this.geometryWithoutMargin) return;
    const baseBounds = this.bounds(this.geometryWithoutMargin);
    if (this.marginNm === 0) {
      this.geometry.set(this.geometryWithoutMargin);
      return;
    }
    const centerLat = (baseBounds[1] + baseBounds[3]) / 2;
    const latMargin = this.marginNm / 60;
    const lonMargin = latMargin / Math.max(0.2, Math.cos(centerLat * Math.PI / 180));
    this.geometry.set(rectangle([
      Math.max(-180, baseBounds[0] - lonMargin),
      Math.max(-85, baseBounds[1] - latMargin),
      Math.min(180, baseBounds[2] + lonMargin),
      Math.min(85, baseBounds[3] + latMargin),
    ]));
    this.plan.set(null);
  }

  clearArea(): void {
    this.geometry.set(null);
    this.geometryWithoutMargin = null;
    this.plan.set(null);
    this.marginNm = 0;
  }

  calculatePlan(): void {
    const geometry = this.geometry();
    if (!geometry || this.planning()) return;
    this.planning.set(true);
    this.error.set(null);
    this.catalog.planPackage({
      name: this.packageName.trim() || 'Offline chart area',
      geometry,
      profile: this.profile,
      storageBudgetBytes: this.storageBudgetGb * 1024 ** 3,
    }).subscribe({
      next: (plan) => {
        this.plan.set(plan);
        this.planning.set(false);
      },
      error: (error) => {
        this.planning.set(false);
        this.error.set(this.message(error, 'The package plan could not be calculated.'));
      },
    });
  }

  createPackage(): void {
    const plan = this.plan();
    if (!plan?.canCreate || this.creating()) return;
    this.creating.set(true);
    this.catalog.createPackage(plan.id).subscribe({
      next: () => {
        this.creating.set(false);
        this.plan.set(null);
        this.loadPackages();
        this.packageChanged.emit();
      },
      error: (error) => {
        this.creating.set(false);
        this.error.set(this.message(error, 'The package could not be created.'));
      },
    });
  }

  loadPackages(): void {
    this.catalog.listPackages().subscribe({
      next: (packages) => this.packages.set(packages),
      error: () => this.packages.set([]),
    });
  }

  loadLocalCharts(): void {
    this.catalog.listLocalCharts().subscribe({
      next: (charts) => this.localCharts.set(charts.filter((chart) => chart.available && chart.id !== 'emodnet-bathymetry')),
      error: () => this.localCharts.set([]),
    });
  }

  repair(item: PackageManifest): void {
    this.catalog.repairPackage(item.id).subscribe({
      next: () => this.loadPackages(),
      error: (error) => this.error.set(this.message(error, 'Package repair failed.')),
    });
  }

  cancel(item: PackageManifest): void {
    this.catalog.cancelPackage(item.id).subscribe({
      next: () => this.loadPackages(),
      error: (error) => this.error.set(this.message(error, 'Package cancellation failed.')),
    });
  }

  remove(item: PackageManifest): void {
    this.catalog.deletePackage(item.id).subscribe({
      next: () => {
        this.loadPackages();
        this.packageChanged.emit();
      },
      error: (error) => this.error.set(this.message(error, 'Package manifest deletion failed.')),
    });
  }

  pendingImportLayers(item: PackageManifest) {
    return item.layers.filter((layer) =>
      layer.state !== 'ready'
      && (layer.acquisition === 'licensed-import' || layer.acquisition === 'manual-import'),
    );
  }

  compatibleCharts(role: string): EngineChartSource[] {
    if (role === 'official-enc' || role === 'coastline' || role === 'seamarks') {
      return this.localCharts().filter((chart) => chart.kind === 'vector');
    }
    return this.localCharts().filter((chart) => chart.kind === 'raster' || chart.kind === 'bathymetry');
  }

  attachmentKey(packageId: string, layerId: string): string {
    return `${packageId}:${layerId}`;
  }

  setAttachment(packageId: string, layerId: string, chartId: string): void {
    this.attachSelections = { ...this.attachSelections, [this.attachmentKey(packageId, layerId)]: chartId };
  }

  attach(item: PackageManifest, layerId: string): void {
    const key = this.attachmentKey(item.id, layerId);
    const chartId = this.attachSelections[key];
    if (!chartId) return;
    this.catalog.attachPackageLayer(item.id, layerId, chartId).subscribe({
      next: () => {
        const next = { ...this.attachSelections };
        delete next[key];
        this.attachSelections = next;
        this.loadPackages();
        this.packageChanged.emit();
      },
      error: (error) => this.error.set(this.message(error, 'The imported chart could not be attached.')),
    });
  }

  vertexCount(area: AreaGeometry): number {
    return Math.max(0, area.coordinates[0]?.length ?? 0) - 1;
  }

  bounds(area: AreaGeometry): [number, number, number, number] {
    const points = area.coordinates[0] ?? [];
    const lons = points.map((point) => point[0]!);
    const lats = points.map((point) => point[1]!);
    return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
  }

  formatBounds(area: AreaGeometry): string {
    return this.bounds(area).map((value) => value.toFixed(4)).join(', ');
  }

  formatBytes(bytes: number): string {
    if (bytes < 1024 ** 2) return `${Math.ceil(bytes / 1024)} KB`;
    if (bytes < 1024 ** 3) return `${Math.ceil(bytes / 1024 ** 2)} MB`;
    return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  }

  acquisitionLabel(value: string): string {
    return ({
      automatic: 'Automatic legal download',
      'licensed-import': 'Licensed import required',
      'manual-import': 'Guided legal import',
      'online-reference': 'Online reference only',
    } as Record<string, string>)[value] ?? value;
  }

  navigationLabel(value: string): string {
    return ({
      'official-source': 'Official source data',
      supplementary: 'Supplementary situational information',
      'not-for-navigation': 'Not suitable for navigation',
    } as Record<string, string>)[value] ?? value;
  }

  readyLayers(item: PackageManifest): number {
    return item.layers.filter((layer) => layer.state === 'ready').length;
  }

  hasReadyChart(item: PackageManifest): boolean {
    return item.layers.some((layer) => layer.state === 'ready' && Boolean(layer.chartId));
  }

  private setGeometry(geometry: AreaGeometry, label: string): void {
    this.geometryWithoutMargin = cloneGeometry(geometry);
    this.geometry.set(cloneGeometry(geometry));
    this.areaLabel.set(label);
    this.marginNm = 0;
    this.plan.set(null);
    const [west, south, east, north] = this.bounds(geometry);
    Object.assign(this, { west, south, east, north });
  }

  private message(error: unknown, fallback: string): string {
    const candidate = error as { error?: { message?: unknown }; message?: unknown };
    return typeof candidate?.error?.message === 'string'
      ? candidate.error.message
      : typeof candidate?.message === 'string'
        ? candidate.message
        : fallback;
  }
}

const rectangle = (bounds: [number, number, number, number]): AreaGeometry => ({
  type: 'Polygon',
  coordinates: [[
    [bounds[0], bounds[1]],
    [bounds[2], bounds[1]],
    [bounds[2], bounds[3]],
    [bounds[0], bounds[3]],
    [bounds[0], bounds[1]],
  ]],
});

const cloneGeometry = (geometry: AreaGeometry): AreaGeometry => ({
  type: 'Polygon',
  coordinates: geometry.coordinates.map((ring) => ring.map((point) => [...point])),
});
