import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { APP_ENVIRONMENT } from '../../core/config/app-environment.token';

export type EngineChartKind = 'raster' | 'vector' | 'bathymetry';
export type EngineChartJobStatus = 'queued' | 'running' | 'completed' | 'failed';
export type EngineChartImportKind = 'mbtiles' | 'raster' | 's57';

export interface EngineChartSource {
  id: string;
  label: string;
  kind: EngineChartKind;
  description?: string;
  attribution?: string;
  minZoom?: number;
  maxZoom?: number;
  tileUrl?: string;
  styleUrl?: string;
  available: boolean;
  metadata?: Record<string, string>;
}

export interface EngineChartJob {
  id: string;
  /** An import kind, or the engine's own such as `enc-download`. */
  kind: string;
  status: EngineChartJobStatus;
  chartId: string;
  label: string;
  createdAt: string;
  updatedAt: string;
  /** Bytes, or tiles in an area download. */
  progress?: { stage: 'downloading' | 'converting'; done?: number; total?: number };
  error?: string;
  result?: EngineChartSource;
}

export interface EngineProviderDiagnostic {
  id: string;
  available: boolean;
  lastSuccessAt?: string;
  lastErrorAt?: string;
  lastError?: string;
}

/** How the last request to one weather or sea feed of the engine ended. */
export interface EngineSourceHealth {
  id: string;
  requests: number;
  lastSuccessAt?: string;
  lastErrorAt?: string;
  lastError?: string;
}

export interface EngineDiagnostics {
  status: string;
  /** Absent on engines older than the diagnostics view. */
  checkedAt?: string;
  uptimeSeconds?: number;
  sources?: EngineSourceHealth[];
  weatherConfigured: boolean;
  environmentSync: {
    enabled: boolean;
    running: boolean;
    lastStartedAt?: string;
    lastCompletedAt?: string;
    lastError?: string;
    nextAttemptAt?: string;
  };
  xyzProviders: EngineProviderDiagnostic[];
  wmsProviders: EngineProviderDiagnostic[];
}

export interface EngineStorageStatus {
  totalBytes: number;
  availableBytes: number;
  reserveBytes: number;
  quotaBytes: number;
  evictableUsedBytes: number;
  pressure: boolean;
  categories: Array<{ id: 'tiles' | 'weather' | 'environment'; usedBytes: number; fileCount: number }>;
  lastPrunedAt?: string;
  lastFreedBytes?: number;
}

export interface EncHazardResponse {
  coverage: 'available' | 'unavailable';
  advisoryOnly: true;
  safetyDepthM: number;
  minDepthM: number | null;
  sector: GeoJSON.Feature<GeoJSON.Polygon>['geometry'];
  hazards: GeoJSON.FeatureCollection;
  evaluatedChartIds: string[];
  indexedChartCount: number;
}

export interface IhmFeatureInfoAttribute {
  label: string;
  acronym: string | null;
  value: string;
}

export interface IhmFeatureInfoFeature {
  title: string;
  objectClass: string | null;
  cell: string | null;
  kind: 'feature' | 'context';
  attributes: IhmFeatureInfoAttribute[];
  details: string;
}

export interface IhmFeatureInfoResponse {
  source: string;
  position: { longitude: number; latitude: number };
  features: IhmFeatureInfoFeature[];
  advisoryOnly: true;
  disclaimer: string;
}

export interface MarineMaskResponse extends GeoJSON.FeatureCollection {
  properties: {
    source: 'enc' | 'official-coast' | 'global-fallback';
    coverage: 'available' | 'fallback' | 'unavailable';
    chartIds: string[];
    precision: 'enc-vector' | 'coastal-fallback';
    fallbackUsed: boolean;
    advisoryOnly: true;
  };
}

export interface EncDepthOverlayResponse extends GeoJSON.FeatureCollection {
  properties: {
    coverage: 'available' | 'unavailable';
    chartIds: string[];
    safetyDepthM: number;
    advisoryOnly: true;
  };
}

export interface EncCellUpdate {
  chartId: string;
  cellName: string;
  state: 'current' | 'update-available' | 'new-edition' | 'not-in-catalog' | 'unknown';
}

export interface GribFile {
  id: string;
  label: string;
  source: 'upload' | 'gfs' | 'gfswave';
  importedAt: string;
  runTime: string | null;
  bbox: [number, number, number, number];
  variables: Array<'wind' | 'waves'>;
  frames: Array<{ validTime: string }>;
  sizeBytes: number;
  /** Last forecast time in the file. */
  expiresAt: string;
}

export interface GribJob {
  id: string;
  status: 'running' | 'completed' | 'failed';
  stage: 'downloading' | 'converting';
  /** Forecast steps fetched out of `total`. */
  done: number;
  total: number;
  result?: GribFile;
  error?: string;
}

export interface EncRouteCheckResponse {
  coverage: 'available' | 'unavailable';
  advisoryOnly: true;
  safetyDepthM: number;
  legs: Array<{ index: number; unsafe: boolean; truncated: boolean; minDepthM: number | null }>;
}

@Injectable({ providedIn: 'root' })
export class ChartEngineApiService {
  private readonly http = inject(HttpClient);
  private readonly environment = inject(APP_ENVIRONMENT);
  private readonly baseUrl = this.environment.chartEngineApiUrl.replace(/\/$/, '');

  health() {
    return this.http.get<{ status: string; service: string }>(`${this.baseUrl}/health`);
  }

  /** Asks the server of this UI, not the engine, which is down: see scripts/chart-engine-launcher.mjs. */
  startEngine() {
    return this.http.post<{ status: string }>('/api/chart-engine/start', null);
  }

  diagnostics() {
    return this.http.get<EngineDiagnostics>(`${this.baseUrl}/health/diagnostics`);
  }

  storageStatus() {
    return this.http.get<EngineStorageStatus>(`${this.baseUrl}/catalog/storage`);
  }

  pruneStorage() {
    return this.http.post<EngineStorageStatus>(`${this.baseUrl}/catalog/storage/prune`, {});
  }

  queryEncHazards(request: {
    chartIds: string[];
    position: { latitude: number; longitude: number };
    courseDeg: number;
    speedMps: number;
    draftM: number;
    underKeelClearanceM: number;
    safetyDepthM: number;
    lookAheadMinutes: number;
    corridorWidthM: number;
  }) {
    return this.http.post<EncHazardResponse>(`${this.baseUrl}/catalog/enc/hazards/query`, request);
  }

  /** Imported ENC cells against the NOAA catalogue. */
  encUpdates() {
    return this.http.get<{ catalogAvailable: boolean; cells: EncCellUpdate[] }>(`${this.baseUrl}/charts/enc/updates`);
  }

  checkEncRoute(request: {
    chartIds: string[];
    waypoints: Array<{ latitude: number; longitude: number }>;
    draftM: number;
    underKeelClearanceM: number;
    safetyDepthM: number;
    corridorWidthM: number;
  }) {
    return this.http.post<EncRouteCheckResponse>(`${this.baseUrl}/catalog/enc/route/check`, request);
  }

  listGribs() {
    return this.http.get<{ gribs: GribFile[] }>(`${this.baseUrl}/grib`);
  }

  importGrib(file: File) {
    const form = new FormData();
    form.append('file', file);
    form.append('label', file.name);
    // Events, so the caller can show upload progress.
    return this.http.post<GribFile>(`${this.baseUrl}/grib/import`, form, { reportProgress: true, observe: 'events' });
  }

  /** Starts downloading one model run for the area from NOAA NOMADS; poll the job with getGribJob. */
  downloadGrib(request: { model: GribFile['source']; bbox: [number, number, number, number]; hours: number }) {
    return this.http.post<GribJob>(`${this.baseUrl}/grib/download`, request);
  }

  getGribJob(id: string) {
    return this.http.get<GribJob>(`${this.baseUrl}/grib/jobs/${encodeURIComponent(id)}`);
  }

  deleteGrib(id: string) {
    return this.http.delete<void>(`${this.baseUrl}/grib/${encodeURIComponent(id)}`);
  }

  ihmFeatureInfo(longitude: number, latitude: number, zoom: number) {
    return this.http.get<IhmFeatureInfoResponse>(`${this.baseUrl}/catalog/ihm/feature-info`, {
      params: { lng: longitude, lat: latitude, zoom },
    });
  }

  marineMask(params: { bbox: [number, number, number, number]; area?: GeoJSON.Polygon }) {
    return this.http.get<MarineMaskResponse>(`${this.baseUrl}/catalog/enc/marine-mask.geojson`, {
      params: {
        bbox: params.bbox.join(','),
        ...(params.area ? { area: JSON.stringify(params.area) } : {}),
      },
    });
  }

  encDepthOverlay(params: {
    bbox: [number, number, number, number];
    area?: GeoJSON.Polygon;
    safetyDepthM: number;
    layers: string[];
  }) {
    return this.http.get<EncDepthOverlayResponse>(`${this.baseUrl}/catalog/enc/depth-overlay.geojson`, {
      params: {
        bbox: params.bbox.join(','),
        safetyDepthM: params.safetyDepthM,
        layers: params.layers.join(','),
        ...(params.area ? { area: JSON.stringify(params.area) } : {}),
      },
    });
  }

  syncEnvironment() {
    return this.http.post<EngineDiagnostics['environmentSync']>(
      `${this.baseUrl}/environment/sync`,
      {},
    );
  }

  listCharts() {
    return this.http.get<{ charts: EngineChartSource[] }>(`${this.baseUrl}/charts`).pipe(
      map(({ charts }) => ({ charts: charts.map((chart) => this.normalizeChartUrl(chart)) })),
    );
  }

  importChart(kind: EngineChartImportKind, request: {
    file: File;
    id: string;
    label: string;
  }) {
    const form = new FormData();
    form.append('file', request.file);
    form.append('id', request.id);
    form.append('label', request.label);
    return this.http.post<EngineChartJob>(`${this.baseUrl}/charts/import/${kind}`, form);
  }

  /** Downloads and imports since the engine started, newest first. */
  listJobs() {
    return this.http.get<{ jobs: EngineChartJob[] }>(`${this.baseUrl}/charts/jobs`).pipe(map(({ jobs }) => jobs));
  }

  deleteChart(chartId: string) {
    return this.http.delete<void>(`${this.baseUrl}/charts/${encodeURIComponent(chartId)}`);
  }

  listCatalogSources() {
    return this.http.get<{ sources: Array<{
      id: string;
      name: string;
      description: string;
      region: string;
      kind: string;
      availability: string;
      attribution: string;
      minZoom?: number;
      maxZoom?: number;
      enabled: boolean;
    }> }>(`${this.baseUrl}/catalog/sources`);
  }

  getCatalogSource(providerId: string) {
    return this.http.get<{
      id: string;
      name: string;
      description: string;
      region: string;
      kind: string;
      availability: string;
      attribution: string;
      license: string;
      endpoints: Record<string, string>;
      minZoom?: number;
      maxZoom?: number;
      enabled: boolean;
    }>(`${this.baseUrl}/catalog/sources/${encodeURIComponent(providerId)}`);
  }

  private normalizeChartUrl(chart: EngineChartSource): EngineChartSource {
    const tileUrl = chart.tileUrl?.replace(/^https?:\/\/localhost:8088/i, this.baseUrl);
    const styleUrl = chart.styleUrl?.replace(/^https?:\/\/localhost:8088/i, this.baseUrl);
    return {
      ...chart,
      ...(tileUrl ? { tileUrl } : {}),
      ...(styleUrl ? { styleUrl } : {}),
    };
  }
}
