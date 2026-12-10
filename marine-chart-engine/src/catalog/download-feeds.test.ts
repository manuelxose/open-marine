import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCommunityCatalog, parseNoaaRegions, parseUsaceCatalog, toEntries } from './download-feeds.js';

const catalogue = (...charts: Array<[title: string, url: string]>): string => `<?xml version="1.0"?><RncProductCatalogChartCatalogs>
  <title>Charts</title>${charts.map(([title, url], index) => `<chart><number>${index}</number><title>${title}</title>
  <zipfile_location>${url}</zipfile_location><zipfile_datetime_iso8601>2026-12-08T08:44:52Z</zipfile_datetime_iso8601></chart>`).join('')}
</RncProductCatalogChartCatalogs>`;

test('a chart keeps its id when a new version changes the title', () => {
  const ids = (title: string): string[] => toEntries(
    { provider: { id: 'nl-ienc' }, hosts: ['example.org'] },
    parseCommunityCatalog(catalogue([title, 'https://example.org/a.zip'])),
  ).map(({ id }) => id);
  assert.deepEqual(ids('Zeeland met Diepte &#x2013; 2026 &#x2013; Week 50&#x2013; 47 MB (0)'), ['nl-ienc-zeeland-met-diepte']);
  assert.deepEqual(ids('Zeeland met Diepte &#x2013; 2027 &#x2013; Week 2&#x2013; 48 MB (3)'), ['nl-ienc-zeeland-met-diepte']);
});

test('only https links to the authority are offered, and repeated names get their own id', () => {
  const entries = toEntries({ provider: { id: 'p' }, hosts: ['example.org'], skip: /test/i }, parseCommunityCatalog(catalogue(
    ['1H7D1430 - Dunav - Mohács', 'https://example.org/1.zip'],
    ['Odra', 'https://example.org/2.zip'],
    ['Odra', 'https://example.org/3.zip'],
    ['Elsewhere', 'https://example.org.evil.net/4.zip'],
    ['Plain', 'http://example.org/5.zip'],
    ['Test chart', 'https://example.org/6.zip'],
  )));
  assert.deepEqual(entries.map(({ id }) => id), ['p-1h7d1430', 'p-odra', 'p-odra-2']);
  assert.equal(entries[0]!.cellName, '1H7D1430');
});

test('the USACE catalogue gives the S-57 link, not the shapefile', () => {
  const [chart] = parseUsaceCatalog(`<IENCU37ProductCatalog><Cell><name>U37AG001</name>
    <location><from>Pittsburgh, PA</from><to>Lock 8</to></location><river_name>Allegheny</river_name>
    <area><north>40.8</north><south>40.4</south><east>-79.5</east><west>-80</west></area>
    <shp_file><location>https://ienccloud.us/shape.zip</location></shp_file>
    <s57_file><location>https://ienccloud.us/U37AG001.zip</location><date_posted>06/30/2026</date_posted><file_size>7.5 MB</file_size></s57_file>
  </Cell></IENCU37ProductCatalog>`);
  assert.deepEqual(chart, {
    key: 'U37AG001',
    cellName: 'U37AG001',
    label: 'U37AG001 · Allegheny: Pittsburgh, PA – Lock 8',
    format: 's57',
    downloadUrl: 'https://ienccloud.us/U37AG001.zip',
    bounds: [-80, 40.4, -79.5, 40.8],
    sizeBytes: 7_864_320,
    lastUpdated: '2026-06-30T00:00:00.000Z',
  });
});

test('the NOAA regions are ready-made MBTiles with their area and size', () => {
  const [chart] = parseNoaaRegions(JSON.stringify({ features: [{
    geometry: { type: 'Polygon', coordinates: [[[-76.7, 42.8], [-69.2, 42.8], [-69.2, 45.5], [-76.7, 42.8]]] },
    properties: { name: 'ncds_01a', date_creat: '05 28 2024, 17:35', size: 2, baseline: 'https://distribution.charts.noaa.gov/a.mbtiles' },
  }] }));
  assert.deepEqual(chart?.bounds, [-76.7, 42.8, -69.2, 45.5]);
  assert.equal(chart?.lastUpdated, '2024-05-28T17:35:00Z');
  assert.equal(chart?.sizeBytes, 2 * 1024 ** 2);
});
