import path from 'node:path';
import type { RemoteChartEntry } from '../types/catalog.types.js';
import type { EncCellInfo } from './chart-import.service.js';

export interface EncManifestSummary {
  chartId: string;
  sourceCell: string;
  cell?: EncCellInfo;
}

export type EncUpdateState = 'current' | 'update-available' | 'new-edition' | 'not-in-catalog' | 'unknown';

export interface EncUpdateStatus {
  chartId: string;
  cellName: string;
  state: EncUpdateState;
  local: { edition?: number; update?: number };
  remote?: { edition?: number; update?: number; downloadUrl?: string };
}

/**
 * Compares imported ENC cells with a provider catalogue (NOAA ENCProdCat.xml): a higher edition
 * means a new edition to download, a higher update number on the same edition means updates.
 * `unknown` when either side has no edition (old import, or the catalogue could not be fetched).
 */
export function compareEncUpdates(local: EncManifestSummary[], remote: RemoteChartEntry[]): EncUpdateStatus[] {
  const catalogHasEditions = remote.some((entry) => entry.encEdition !== undefined);
  const byCell = new Map(remote.filter((e) => e.cellName).map((e) => [e.cellName!.toUpperCase(), e]));
  return local.map((manifest) => {
    const cellName = path.basename(manifest.sourceCell, path.extname(manifest.sourceCell)).toUpperCase();
    const localVersion = { edition: manifest.cell?.edition, update: manifest.cell?.update ?? 0 };
    const base = { chartId: manifest.chartId, cellName, local: localVersion };
    if (!catalogHasEditions) return { ...base, state: 'unknown' };
    const entry = byCell.get(cellName);
    if (!entry) return { ...base, state: 'not-in-catalog' };
    const remoteVersion = { edition: entry.encEdition, update: entry.encUpdate ?? 0, downloadUrl: entry.downloadUrl };
    if (localVersion.edition === undefined || remoteVersion.edition === undefined) {
      return { ...base, remote: remoteVersion, state: 'unknown' };
    }
    const state: EncUpdateState =
      remoteVersion.edition > localVersion.edition ? 'new-edition'
        : remoteVersion.edition === localVersion.edition && remoteVersion.update > localVersion.update ? 'update-available'
          : 'current';
    return { ...base, remote: remoteVersion, state };
  });
}
