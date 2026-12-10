import { NoaaCatalogClient } from '../catalog/noaa-catalog.js';
import { IhmCatalogClient } from '../catalog/ihm-catalog.js';
import { EmodnetCatalogClient } from '../catalog/emodnet-catalog.js';
import { GebcoCatalogClient } from '../catalog/gebco-catalog.js';
import { DownloadFeedClient } from '../catalog/download-feeds.js';
import type { RemoteChartEntry, ChartCatalogFilter } from '../types/catalog.types.js';

export class RemoteChartCatalogService {
  private readonly noaa = new NoaaCatalogClient();
  private readonly ihm = new IhmCatalogClient();
  private readonly emodnet = new EmodnetCatalogClient();
  private readonly gebco = new GebcoCatalogClient();
  private readonly feeds = new DownloadFeedClient();

  async listCharts(providerId: string, filter?: ChartCatalogFilter): Promise<RemoteChartEntry[]> {
    switch (providerId) {
      case 'noaa-enc':
        return this.noaa.fetchCatalog(filter);
      case 'ihm-enc-wms':
        return this.ihm.fetchCatalog(filter);
      case 'emodnet-bathymetry':
        return this.emodnet.fetchCatalog(filter);
      case 'gebco':
        return this.gebco.fetchCatalog(filter);
      default:
        return this.feeds.has(providerId) ? this.feeds.fetchCatalog(providerId, filter) : [];
    }
  }
}
