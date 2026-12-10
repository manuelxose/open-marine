import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { SafeArchiveExtractor } from '../download/safe-archive-extractor.js';
import type { ChartImportRequest, LocalChartRegistryEntry, LocalChartSource } from '../types/chart-source.types.js';
import type { ChartRegistryService } from './chart-registry.service.js';
import type { MbtilesService } from './mbtiles.service.js';
import { ProcessRunnerService, type ExternalCommand } from './process-runner.service.js';

export const encManifestPath = (chartId: string): string =>
  path.join(config.dataDir, 'charts', `${chartId}.mbtiles.enc-manifest.json`);

export class ChartImportService {
  private readonly runner = new ProcessRunnerService();

  constructor(
    private readonly registry: ChartRegistryService,
    private readonly mbtiles: MbtilesService,
  ) {}

  async importMbtiles(request: ChartImportRequest): Promise<LocalChartSource> {
    this.validateRequest(request);
    const metadata = this.mbtiles.readMetadata(request.sourceFile);
    if (!metadata) {
      throw new Error(`Invalid MBTiles file or missing metadata table: ${request.sourceFile}`);
    }
    this.mbtiles.close(request.sourceFile);
    const targetFile = await this.copyMbtiles(request);
    return this.register({ ...request, kind: metadata['format'] === 'pbf' ? 'vector' : 'raster' }, targetFile, metadata);
  }

  async importRaster(request: ChartImportRequest): Promise<LocalChartSource> {
    this.validateRequest({ ...request, kind: 'raster' });
    const targetFile = this.targetMbtilesPath(request.id);
    try {
      await this.runner.assertToolAvailable('gdal_translate');
      await this.runner.assertToolAvailable('gdaladdo');
    } catch (error) {
      throw new Error('GeoTIFF and KAP charts need GDAL on the computer of the chart server.', { cause: error });
    }
    await this.runCommands([
      {
        command: 'gdal_translate',
        args: ['-of', 'MBTILES', '-co', 'TILE_FORMAT=PNG', request.sourceFile, targetFile],
      },
      {
        command: 'gdaladdo',
        args: ['-r', 'average', targetFile, '2', '4', '8', '16'],
      },
    ]);
    const metadata = this.mbtiles.readMetadata(targetFile) ?? {};
    return this.register({ ...request, kind: 'raster' }, targetFile, metadata);
  }

  /** Open S-57: a single .000 cell, or a ZIP or folder with one or more cells and their updates. */
  async importS57(request: ChartImportRequest): Promise<LocalChartSource> {
    this.validateRequest({ ...request, kind: 'vector' });
    const workDir = path.join(config.uploadDir, `${request.id}-s57-work`);
    await fs.rm(workDir, { recursive: true, force: true });
    await fs.mkdir(workDir, { recursive: true });
    try {
      let source = request.sourceFile;
      if (await isZip(source)) {
        source = path.join(workDir, 'extracted');
        await new SafeArchiveExtractor().extractZip(request.sourceFile, source);
      }
      const converted = path.join(workDir, 'chart.mbtiles');
      await this.convertS57({ chartId: request.id, label: request.label, source, target: converted });
      // The chart in use is replaced only now, so a failed update leaves the old one working.
      const target = this.targetMbtilesPath(request.id);
      await fs.mkdir(path.dirname(target), { recursive: true });
      this.mbtiles.close(target);
      for (const suffix of ['', '.enc-index.sqlite', '.enc-manifest.json']) {
        await moveFile(`${converted}${suffix}`, `${target}${suffix}`);
      }
      return await this.register({ ...request, kind: 'vector' }, target, this.mbtiles.readMetadata(target) ?? { format: 'pbf' });
    } finally {
      await fs.rm(workDir, { recursive: true, force: true });
    }
  }

  /** In its own process: a large chart takes seconds of computing, which would stop the tiles meanwhile. */
  private convertS57(request: { chartId: string; label: string; source: string; target: string }): Promise<void> {
    const self = fileURLToPath(import.meta.url);
    const script = path.resolve(path.dirname(self), '..', 'cli', `convert-s57${path.extname(self)}`);
    return new Promise((resolve, reject) => {
      const child = fork(script, [
        '--input', request.source, '--output', request.target, '--id', request.chartId, '--label', request.label,
      ], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
      let errors = '';
      child.stderr?.on('data', (chunk: Buffer) => { errors = (errors + chunk.toString()).slice(-4_000); });
      child.on('error', reject);
      child.on('exit', (code) => {
        if (code === 0) resolve();
        else reject(new Error(errors.trim().split('\n').at(-1) || `The S-57 conversion stopped (${code ?? 'no code'})`));
      });
    });
  }

  async delete(chartId: string): Promise<boolean> {
    const deleted = await this.registry.delete(chartId);
    if (!deleted) {
      return false;
    }
    const target = this.targetMbtilesPath(chartId);
    this.mbtiles.close(target);
    await fs.rm(target, { force: true });
    await fs.rm(`${target}.enc-index.sqlite`, { force: true });
    await fs.rm(encManifestPath(chartId), { force: true });
    return true;
  }

  private async copyMbtiles(request: ChartImportRequest): Promise<string> {
    const targetFile = this.targetMbtilesPath(request.id);
    await fs.mkdir(path.dirname(targetFile), { recursive: true });
    if (fsSync.existsSync(targetFile) && !request.force) {
      throw new Error(`Chart already exists: ${request.id}`);
    }
    this.mbtiles.close(targetFile);
    if (request.moveSource) await moveFile(request.sourceFile, targetFile);
    else await fs.copyFile(request.sourceFile, targetFile);
    return targetFile;
  }

  private async register(
    request: ChartImportRequest,
    targetFile: string,
    metadata: Record<string, string>,
  ): Promise<LocalChartSource> {
    const entry: LocalChartRegistryEntry = {
      id: request.id,
      label: request.label,
      kind: request.kind,
      storage: 'mbtiles',
      description: request.description ?? metadata['description'] ?? `Local ${request.kind} chart.`,
      attribution: request.attribution ?? metadata['attribution'] ?? 'Local chart data',
      ...(request.minZoom !== undefined ? { minZoom: request.minZoom } : this.metadataZoom(metadata, 'minzoom')),
      ...(request.maxZoom !== undefined ? { maxZoom: request.maxZoom } : this.metadataZoom(metadata, 'maxzoom')),
      tileUrl: `http://localhost:8088/charts/${request.id}/${request.kind === 'raster' ? 'raster' : 'vector'}/{z}/{x}/{y}.${request.kind === 'raster' ? 'png' : 'pbf'}`,
      mbtilesFile: path.relative(process.cwd(), targetFile),
    };
    return this.registry.upsert(entry);
  }

  private metadataZoom(metadata: Record<string, string>, key: string): { minZoom?: number; maxZoom?: number } {
    const parsed = Number.parseInt(metadata[key] ?? '', 10);
    if (!Number.isInteger(parsed)) {
      return {};
    }
    return key === 'minzoom' ? { minZoom: parsed } : { maxZoom: parsed };
  }

  private validateRequest(request: ChartImportRequest): void {
    if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(request.id)) {
      throw new Error('Chart id must be lowercase kebab-case and 2-63 characters long');
    }
    if (!fsSync.existsSync(request.sourceFile)) {
      throw new Error(`Source file not found: ${request.sourceFile}`);
    }
  }

  private targetMbtilesPath(chartId: string): string {
    return path.join(config.dataDir, 'charts', `${chartId}.mbtiles`);
  }

  private async runCommands(commands: ExternalCommand[]): Promise<void> {
    for (const command of commands) {
      await this.runner.run(command);
    }
  }
}

const isZip = async (file: string): Promise<boolean> => {
  if ((await fs.stat(file)).isDirectory()) return false;
  const handle = await fs.open(file, 'r');
  try {
    const { buffer } = await handle.read(Buffer.alloc(4), 0, 4, 0);
    return buffer.readUInt32LE(0) === 0x04034b50;
  } finally {
    await handle.close();
  }
};

/** Uploads and charts can be on different disks, where a rename is not possible. */
const moveFile = async (from: string, to: string): Promise<void> => {
  try {
    await fs.rename(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    await fs.copyFile(from, to);
    await fs.rm(from);
  }
};
