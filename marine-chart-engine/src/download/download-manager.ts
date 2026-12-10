import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import type { RemoteChartEntry } from '../types/catalog.types.js';
import type { ChartJob } from '../types/chart-source.types.js';
import type { ChartImportService } from '../services/chart-import.service.js';
import type { ChartJobService } from '../services/chart-job.service.js';
import type { ChartRegistryService } from '../services/chart-registry.service.js';
import type { TileCacheService } from '../services/tile-cache.service.js';
import type { XyzProxyService } from '../services/xyz-proxy.service.js';
import type { WmsProxyService } from '../services/wms-proxy.service.js';
import type { DownloadStateService, DownloadedChartRecord } from '../services/download-state.service.js';
import { downloadFile } from './file-downloader.js';
import { TileBatchDownloader, type AreaDownloadRequest, type DownloadProgress } from './tile-batch-downloader.js';

export interface ChartDownloadRequest {
  entry: RemoteChartEntry;
  /** Local chart id: an installed one is replaced. */
  id: string;
  label: string;
  attribution: string;
  description?: string;
  expectedSha256?: string;
}

export class DownloadManager {
  private readonly tileDownloader: TileBatchDownloader;
  private readonly progress = new Map<string, DownloadProgress>();

  constructor(
    private readonly jobs: ChartJobService,
    private readonly registry: ChartRegistryService,
    private readonly importer: ChartImportService,
    tileCache: TileCacheService,
    xyzProxy: XyzProxyService,
    wmsProxy: WmsProxyService,
    dataDir: string,
    private readonly downloadState: DownloadStateService,
  ) {
    this.tileDownloader = new TileBatchDownloader(tileCache, xyzProxy, wmsProxy, dataDir);
  }

  /**
   * Queue an area download job (XYZ/WMS tiles -> MBTiles cache).
   */
  enqueueAreaDownload(request: AreaDownloadRequest): ChartJob {
    // Area downloads have no separate remote id, so the record key is the local id.
    const record = {
      chartId: request.id,
      providerId: request.providerId,
      localChartId: request.id,
      label: request.label,
      format: 'xyz-cache' as const,
      bounds: request.bbox,
    };
    return this.jobs.enqueue('area-download', request.id, request.label, ({ signal, report }) => this.recorded(record, async () => {
      await this.tileDownloader.downloadArea(request, {
        signal,
        onProgress: (progress) => {
          this.progress.set(request.id, progress);
          report({
            stage: 'downloading',
            done: progress.downloadedTiles + progress.skippedTiles + progress.failedTiles,
            total: progress.totalTiles,
          });
        },
      });
      return this.registry.upsert({
        id: request.id,
        label: request.label,
        kind: 'raster',
        storage: 'mbtiles',
        tileUrl: `http://localhost:8088/charts/${request.id}/raster/{z}/{x}/{y}.png`,
        mbtilesFile: `data/charts/${request.id}.mbtiles`,
        minZoom: request.minZoom,
        maxZoom: request.maxZoom,
        ...(request.description ? { description: request.description } : {}),
        ...(request.attribution ? { attribution: request.attribution } : {}),
      });
    }));
  }

  /** Queue the download of a catalogue chart: S-57 is converted, MBTiles is installed as it comes. */
  enqueueChartDownload({ entry, ...request }: ChartDownloadRequest): ChartJob {
    const { downloadUrl } = entry;
    if (!downloadUrl) throw new Error(`Chart ${entry.id} has no download URL`);
    const active = this.jobs.active(request.id);
    if (active) return active;

    const isMbtiles = entry.format === 'mbtiles';
    const record = {
      chartId: entry.id,
      providerId: entry.providerId,
      localChartId: request.id,
      label: request.label,
      format: isMbtiles ? 'mbtiles' as const : 's57' as const,
      sourceUrl: downloadUrl,
      ...(entry.bounds ? { bounds: entry.bounds } : {}),
      ...(entry.sizeBytes !== undefined ? { sizeBytes: entry.sizeBytes } : {}),
      ...(entry.lastUpdated ? { remoteLastUpdated: entry.lastUpdated } : {}),
    };
    return this.jobs.enqueue(isMbtiles ? 'mbtiles-download' : 'enc-download', request.id, request.label, ({ signal, report }) => this.recorded(record, async () => {
      const sourceFile = path.join(config.uploadDir, 'downloads', request.id);
      report({ stage: 'downloading' });
      await downloadFile({
        url: downloadUrl,
        target: sourceFile,
        reserveBytes: config.cacheMinFreeBytes,
        signal,
        onProgress: (done, total) => report({ stage: 'downloading', done, ...(total ? { total } : {}) }),
        ...(request.expectedSha256 ? { expectedSha256: request.expectedSha256 } : {}),
      });
      report({ stage: 'converting' });
      try {
        const chart = {
          id: request.id,
          label: request.label,
          sourceFile,
          attribution: request.attribution,
          ...(request.description ? { description: request.description } : {}),
        };
        return isMbtiles
          ? await this.importer.importMbtiles({ ...chart, kind: 'raster', force: true, moveSource: true })
          : await this.importer.importS57({ ...chart, kind: 'vector' });
      } finally {
        await fs.rm(sourceFile, { force: true });
      }
    }));
  }

  /** Cancel a download, waiting or running, by its chart id. */
  cancel(chartId: string): boolean {
    return this.jobs.cancel(chartId);
  }

  /** Latest progress snapshot for an area download, if running. */
  getProgress(chartId: string): DownloadProgress | null {
    return this.progress.get(chartId) ?? null;
  }

  /** Catalogue id → its download record. Charts deleted or lost since then are left out. */
  records(): Map<string, DownloadedChartRecord> {
    const installed = new Set(this.registry.list().filter((chart) => chart.available).map((chart) => chart.id));
    return new Map(this.downloadState.list()
      .filter((record) => record.status === 'failed' || installed.has(record.localChartId))
      .map((record) => [record.chartId, record]));
  }

  private async recorded<T>(
    record: Omit<DownloadedChartRecord, 'downloadedAt' | 'status'>,
    work: () => Promise<T>,
  ): Promise<T> {
    const downloadedAt = new Date().toISOString();
    try {
      const result = await work();
      await this.downloadState.upsert({ ...record, downloadedAt, convertedAt: new Date().toISOString(), status: 'available' });
      return result;
    } catch (error) {
      // A failed update leaves the installed chart, and its record, as they were.
      if (this.records().get(record.chartId)?.status !== 'available') {
        await this.downloadState.upsert({ ...record, downloadedAt, status: 'failed' });
      }
      throw error;
    }
  }
}
