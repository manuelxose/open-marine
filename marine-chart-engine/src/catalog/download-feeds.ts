import { XMLParser } from 'fast-xml-parser';
import { inView } from './in-view.js';
import type { ChartCatalogFilter, ChartSourceProvider, RemoteChartEntry } from '../types/catalog.types.js';

type Bounds = [number, number, number, number];

interface Feed {
  provider: ChartSourceProvider;
  /** A provider can publish one list per country or river. */
  lists: Array<{ url: string; prefix?: string }>;
  /** Only links to these hosts are offered: the lists of `chartcatalogs` are kept by volunteers. */
  hosts: string[];
  parse(text: string): ListedChart[];
  /** Titles that are not charts to navigate with. */
  skip?: RegExp;
}

interface ListedChart extends Partial<Omit<RemoteChartEntry, 'id' | 'providerId'>> {
  /** Stays the same when the chart is updated. */
  key: string;
  label: string;
  format: 's57' | 'mbtiles';
  downloadUrl: string;
}

// The lists OpenCPN's chart downloader uses; the charts themselves come from each authority.
const community = (name: string): string =>
  `https://raw.githubusercontent.com/chartcatalogs/catalogs/master/${name}_Catalog.xml`;

const provider = (
  id: string,
  name: string,
  description: string,
  region: ChartSourceProvider['region'],
  kind: 'enc-s57' | 'raster',
  attribution: string,
  license: string,
  catalog: string,
): ChartSourceProvider => ({
  id, name, description, region, kind, attribution, license,
  availability: 'offline-capable',
  endpoints: { catalog },
  enabled: true,
});

const inland = (id: string, name: string, attribution: string, lists: Feed['lists'], hosts: string[], skip?: RegExp): Feed => ({
  provider: provider(
    id, name, 'Inland ENC of rivers and canals, published by the waterway authority.', 'europe', 'enc-s57',
    attribution, `Free download; terms of ${attribution}`, lists[0]!.url,
  ),
  lists,
  hosts,
  parse: parseCommunityCatalog,
  ...(skip ? { skip } : {}),
});

const FEEDS: Feed[] = [
  {
    provider: provider(
      'usace-ienc', 'USACE Inland ENC', 'Rivers of the United States: Mississippi, Ohio, Missouri and others.', 'usa', 'enc-s57',
      'U.S. Army Corps of Engineers', 'Free download; terms of the U.S. Army Corps of Engineers',
      'https://ienccloud.us/ienc/products/catalog/IENCU37ProductsCatalog.xml',
    ),
    lists: [{ url: 'https://ienccloud.us/ienc/products/catalog/IENCU37ProductsCatalog.xml' }],
    hosts: ['ienccloud.us'],
    parse: parseUsaceCatalog,
  },
  {
    provider: provider(
      'noaa-ncds', 'NOAA charts by region (MBTiles)', 'All US waters in 47 large raster packages, ready to use. Check the depth unit: it can be feet.', 'usa', 'raster',
      'NOAA Office of Coast Survey', 'Public Domain',
      'https://distribution.charts.noaa.gov/ncds/index.html',
    ),
    lists: [{
      url: 'https://gis.charttools.noaa.gov/arcgis/rest/services/MarineChart_Services/ncds_tilecache_metadata/MapServer/0/query'
        + '?where=1%3D1&outFields=name,date_creat,size,baseline&returnGeometry=true&maxAllowableOffset=0.1&f=geojson',
    }],
    hosts: ['distribution.charts.noaa.gov'],
    parse: parseNoaaRegions,
  },
  inland('euris-ienc', 'EuRIS: Europe, by cell', 'EuRIS', [{ url: community('EURIS_IENC') }], ['www.eurisportal.eu'], /\btest\b/i),
  inland('de-ienc', 'Germany (ELWIS)', 'Wasserstraßen- und Schifffahrtsverwaltung des Bundes', [{ url: community('DE_IENC') }], ['www.elwis.de']),
  inland('nl-ienc', 'Netherlands (Rijkswaterstaat)', 'Rijkswaterstaat', [{ url: community('NL_IENC') }], ['vaarweginformatie.nl'], /test|closed edition/i),
  // shortcut: the French update-only packages (MAJ) are left out, join them to their base chart if VNF resumes them (last one: 2016).
  inland('fr-ienc', 'France (VNF, CNR)', 'Voies navigables de France / Compagnie Nationale du Rhône', [
    { url: community('FR_IENC') },
    { url: community('FR_IENC_RHONE'), prefix: 'Rhône' },
  ], ['www.vnf.fr', 'inforhone.cnr.tm.fr'], /\bMAJ \d/),
  inland('danube-ienc', 'Danube, Sava, Tisza and Drava', 'Danube waterway administrations', [
    { url: community('AT_IENC'), prefix: 'Austria' },
    { url: community('SK_IENC'), prefix: 'Slovakia' },
    { url: community('HU_IENC'), prefix: 'Hungary' },
    { url: community('HR_IENC'), prefix: 'Croatia' },
    { url: community('RS_IENC'), prefix: 'Serbia' },
    { url: community('RO_IENC'), prefix: 'Romania' },
    { url: community('BG_IENC'), prefix: 'Bulgaria' },
  ], ['www.danubeportal.com', 'www.doris.bmimi.gv.at']),
  inland('ch-ienc', 'Switzerland (Rhine)', 'Schweizerische Rheinhäfen', [{ url: community('CH_IENC') }], ['port-of-switzerland.ch']),
  inland('pl-ienc', 'Poland (Oder, Warta)', 'Urząd Żeglugi Śródlądowej', [{ url: community('PL_IENC') }], ['www.szczecin.uzs.gov.pl']),
];

export const DOWNLOAD_PROVIDERS = FEEDS.map((feed) => feed.provider);

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export class DownloadFeedClient {
  private readonly cache = new Map<string, { entries: RemoteChartEntry[]; fetchedAt: number }>();

  constructor(private readonly fetcher: typeof fetch = fetch) {}

  has(providerId: string): boolean {
    return FEEDS.some((feed) => feed.provider.id === providerId);
  }

  async fetchCatalog(providerId: string, filter?: ChartCatalogFilter): Promise<RemoteChartEntry[]> {
    return inView(await this.load(FEEDS.find((feed) => feed.provider.id === providerId)!), filter);
  }

  private async load(feed: Feed): Promise<RemoteChartEntry[]> {
    const cached = this.cache.get(feed.provider.id);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.entries;
    const results = await Promise.allSettled(feed.lists.map(async ({ url, prefix }) => {
      const response = await this.fetcher(url, {
        headers: { 'User-Agent': 'OpenMarine-ChartEngine/0.1.0' },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`Chart catalogue provider returned ${response.status}`);
      return feed.parse(await response.text()).map((chart) => (prefix
        ? { ...chart, key: `${prefix} ${chart.key}`, label: `${prefix} · ${chart.label}` }
        : chart));
    }));
    const charts = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    const failure = results.find((result) => result.status === 'rejected');
    if (charts.length === 0) {
      if (cached) return cached.entries;
      throw new Error(`Chart catalogue: provider returned no charts${failure ? ` (${String(failure.reason)})` : ''}`);
    }
    const entries = toEntries(feed, charts);
    // With a country missing, ask again next time.
    if (!failure) this.cache.set(feed.provider.id, { entries, fetchedAt: Date.now() });
    return entries;
  }
}

export const toEntries = (feed: Pick<Feed, 'hosts' | 'skip'> & { provider: { id: string } }, charts: ListedChart[]): RemoteChartEntry[] => {
  const used = new Map<string, number>();
  return charts.flatMap(({ key, ...chart }) => {
    if (feed.skip?.test(chart.label) || !isAllowedLink(chart.downloadUrl, feed.hosts)) return [];
    // Local chart ids allow 63 characters.
    const slug = `${feed.provider.id}-${slugify(key)}`.slice(0, 58).replace(/-+$/, '');
    const count = (used.get(slug) ?? 0) + 1;
    used.set(slug, count);
    return [{ ...chart, id: count > 1 ? `${slug}-${count}` : slug, providerId: feed.provider.id }];
  });
};

const isAllowedLink = (link: string, hosts: string[]): boolean => {
  if (!URL.canParse(link)) return false;
  const url = new URL(link);
  return url.protocol === 'https:' && hosts.includes(url.hostname);
};

const slugify = (value: string): string => value
  .normalize('NFD')
  .replace(/\p{M}/gu, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

const parseXml = (text: string, list: string): unknown => new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
  htmlEntities: true,
  isArray: (name) => name === list,
}).parse(text);

/** The `<chart>` lists of github.com/chartcatalogs. */
export function parseCommunityCatalog(xml: string): ListedChart[] {
  const root = parseXml(xml, 'chart') as Record<string, { chart?: Array<Record<string, string>> }>;
  const charts = Object.values(root).find((node) => Array.isArray(node?.chart))?.chart ?? [];
  return charts.flatMap((chart) => {
    const downloadUrl = chart['zipfile_location'];
    if (!downloadUrl) return [];
    // "Peene (15)" → "Peene": the number is only the position in the list.
    const title = (chart['title'] || chart['number'] || '').replace(/\s*\([^()]*\)$/, '').trim();
    const cellName = /^([0-9A-Z]{8})(?= - |$)/.exec(title)?.[1];
    return [{
      key: cellName ?? versionless(title),
      label: title,
      format: 's57' as const,
      downloadUrl,
      ...(cellName ? { cellName } : {}),
      ...(chart['zipfile_datetime_iso8601'] ? { lastUpdated: chart['zipfile_datetime_iso8601'] } : {}),
    }];
  });
}

/** "Zeeland 2026 - Week 50 - 47 MB" names the same chart every week. */
const versionless = (title: string): string => title
  .replace(/\d{1,2}\.\d{1,2}\.\d{4}( \d{1,2}:\d{2})?|\b20\d\d(-\d\d-\d\d)?\b|\bweek \d+|[\d.,]+ ?MB\b|\bed\. ?\d+/gi, ' ');

export function parseUsaceCatalog(xml: string): ListedChart[] {
  const cells: Array<Record<string, unknown>> = [];
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'Cell' && Array.isArray(value)) cells.push(...value as Array<Record<string, unknown>>);
      else visit(value);
    }
  };
  visit(parseXml(xml, 'Cell'));
  return cells.flatMap((cell) => {
    const file = cell['s57_file'] as Record<string, string> | undefined;
    const name = cell['name'] as string | undefined;
    if (!name || !file?.['location']) return [];
    const area = cell['area'] as Record<string, string> | undefined;
    const bounds = ['west', 'south', 'east', 'north'].map((side) => Number.parseFloat(area?.[side] ?? ''));
    const route = cell['location'] as Record<string, string> | undefined;
    const size = /^([\d.]+) ?([KMG])B$/i.exec(file['file_size'] ?? '');
    const posted = Date.parse(`${file['date_posted']} UTC`);
    return [{
      key: name,
      cellName: name,
      label: [name, [cell['river_name'], [route?.['from'], route?.['to']].filter(Boolean).join(' – ')].filter(Boolean).join(': ')].join(' · '),
      format: 's57' as const,
      downloadUrl: file['location'],
      ...(bounds.every(Number.isFinite) ? { bounds: bounds as Bounds } : {}),
      ...(size ? { sizeBytes: Math.round(Number(size[1]) * 1024 ** ('KMG'.indexOf(size[2]!.toUpperCase()) + 1)) } : {}),
      ...(Number.isFinite(posted) ? { lastUpdated: new Date(posted).toISOString() } : {}),
    }];
  });
}

export function parseNoaaRegions(json: string): ListedChart[] {
  const { features } = JSON.parse(json) as { features?: Array<{
    geometry: { coordinates: unknown } | null;
    properties: { name: string; date_creat?: string; size?: number; baseline?: string };
  }> };
  return (features ?? []).flatMap(({ geometry, properties }) => {
    if (!properties.baseline) return [];
    const points = (geometry?.coordinates ? [geometry.coordinates] : []).flat(Infinity) as number[];
    const longitudes = points.filter((_, index) => index % 2 === 0);
    const latitudes = points.filter((_, index) => index % 2 === 1);
    const created = /^(\d\d) (\d\d) (\d{4}), (\d\d:\d\d)$/.exec(properties.date_creat ?? '');
    return [{
      key: properties.name.replace(/^ncds_/, ''),
      label: `NOAA ${properties.name.replace('ncds_', 'NCDS ')}`,
      format: 'mbtiles' as const,
      downloadUrl: properties.baseline,
      ...(points.length > 0
        ? { bounds: [Math.min(...longitudes), Math.min(...latitudes), Math.max(...longitudes), Math.max(...latitudes)] as Bounds }
        : {}),
      ...(properties.size ? { sizeBytes: Math.round(properties.size * 1024 ** 2) } : {}),
      ...(created ? { lastUpdated: `${created[3]}-${created[1]}-${created[2]}T${created[4]}:00Z` } : {}),
    }];
  });
}
