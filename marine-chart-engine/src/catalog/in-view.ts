import type { ChartCatalogFilter, RemoteChartEntry } from '../types/catalog.types.js';

/** Entries of the filter's area. Those without bounds stay: their catalogue does not say where they are. */
export const inView = (entries: RemoteChartEntry[], filter?: ChartCatalogFilter): RemoteChartEntry[] => {
  const box = filter?.bbox;
  return box
    ? entries.filter(({ bounds }) => !bounds
      || (bounds[0] <= box[2] && bounds[2] >= box[0] && bounds[1] <= box[3] && bounds[3] >= box[1]))
    : entries;
};
