import type { IhmFeatureInfoFeature } from '../../../data-access/chart/chart-engine-api.service';
import { esPhrases } from '../../../core/i18n/es-phrases';
import { chartInformationDetails, createChartInformationContent } from './chart-information-popup';

// The i18n guard does not see t('…') calls: every phrase asked for is recorded and checked at the end.
const asked = new Set<string>();
const language = { translate: (key: string) => (asked.add(key), key), getCurrentLanguage: () => 'en' as const };

const feature = (
  objectClass: string,
  attributes: Array<[acronym: string, value: string]>,
  kind: 'feature' | 'context' = 'feature',
  title = objectClass,
): IhmFeatureInfoFeature => ({
  title,
  objectClass,
  cell: 'ES504165',
  kind,
  attributes: attributes.map(([acronym, value]) => ({ label: acronym, acronym, value })),
  details: '',
});

// What the IHM service answers for a point in the Ría de Vigo.
const vigo = [
  feature('DEPARE', [['DRVAL1', '20'], ['DRVAL2', '30']]),
  feature('SOUNDG', [['SCAMIN', '89999']]),
  feature('PRCARE', [['INFORM', 'PRECAUTIONARY AREA']], 'feature', 'Precautionary area'),
  feature('M_QUAL', [['CATZOC', 'zone of confidence A1 (1)'], ['SORDAT', '20250726'], ['SURSTA', '20210101'], ['SUREND', '20211231']], 'context'),
  feature('MAGVAR', [['RYRMGV', '2025'], ['SCAMIN', '17999'], ['VALACM', '10'], ['VALMAG', '-1.09']], 'context'),
  feature('M_NSYS', [['MARSYS', 'IALA A (1)']], 'context'),
];

describe('Chart information popup', () => {
  it('answers with the depth range and how it compares with the safety depth', () => {
    const details = chartInformationDetails(vigo, language, 25);
    expect(details.title).toBe('Depth area');
    expect(details.hero).toEqual({ value: '20–30', unit: 'm', state: 'Below safety depth', severity: 'caution' });
    expect(chartInformationDetails(vigo, language, 5).hero?.state).toBe('Above safety depth');
    expect(chartInformationDetails(vigo, language).hero?.state).toBe('Charted depth');
  });

  it('leaves codes and display-only attributes out', () => {
    const details = chartInformationDetails(vigo, language, 5);
    const text = JSON.stringify(details);
    expect(text).not.toContain('SCAMIN');
    expect(text).not.toContain('89999');
    expect(text).not.toContain('(1)');
    // The depths are in the hero, not repeated as facts; a sounding without a depth says nothing.
    expect(details.facts).toEqual([]);
    expect(details.objects).toEqual([{ title: 'Precautionary area', facts: [{ label: 'Information', value: 'PRECAUTIONARY AREA' }] }]);
    expect(details.alsoHere).toEqual(['Sounding']);
  });

  it('sums up the chart cell: quality, survey, variation and buoyage', () => {
    expect(chartInformationDetails(vigo, language).chartData).toEqual([
      { label: 'Data quality', value: 'A1 · high accuracy' },
      { label: 'Surveyed', value: '2021' },
      { label: 'Source date', value: '2025-07-26' },
      { label: 'Magnetic variation', value: '1°05′ W (2025)' },
      { label: 'Annual change', value: '10′ E' },
      { label: 'Buoyage', value: 'IALA A' },
    ]);
  });

  it('puts a hazard first, as a danger, with its sounding as the depth', () => {
    const details = chartInformationDetails([
      feature('DEPARE', [['DRVAL1', '10'], ['DRVAL2', '20']]),
      feature('WRECKS', [['VALSOU', '3.4'], ['CATWRK', 'dangerous wreck (2)'], ['WATLEV', 'always under water/submerged (3)']]),
    ], language, 3);
    expect(details.kind).toBe('hazard');
    expect(details.title).toBe('Wreck');
    expect(details.hero).toEqual({ value: '3.4', unit: 'm', state: 'Hazard', severity: 'danger' });
    expect(details.facts).toContainEqual({ label: 'Water level', value: 'always submerged' });
  });

  it('marks a drying area and says when nothing is charted', () => {
    expect(chartInformationDetails([feature('DEPARE', [['DRVAL1', '-1.2'], ['DRVAL2', '0']])], language, 2).hero)
      .toMatchObject({ value: '-1.2–0', state: 'Dries', severity: 'danger' });
    expect(chartInformationDetails([feature('LNDARE', []), feature('BUAARE', [['SCAMIN', '17999']])], language))
      .toMatchObject({ title: 'Land', kind: 'land', hero: null, alsoHere: ['Built-up area'] });
    expect(chartInformationDetails([], language).kind).toBe('empty');
  });

  it('opens at once while the chart is read, and says so when it fails', () => {
    const loading = createChartInformationContent([-8.72, 42.25], { status: 'loading' }, language);
    expect(loading.getAttribute('aria-busy')).toBe('true');
    expect(loading.textContent).toContain('Reading the chart…');
    expect(loading.textContent).toContain("42° 15.000' N");
    const failed = createChartInformationContent([-8.72, 42.25], { status: 'error' }, language);
    expect(failed.textContent).toContain('Chart information unavailable');
    const ready = createChartInformationContent([-8.72, 42.25], { status: 'ready', features: vigo, disclaimer: 'Public IHM chart, not for navigation. It does not feed the safety alarms.' }, language, 25);
    expect(ready.querySelector('.environment-feature-popup__value')?.textContent).toBe('20–30');
    expect(ready.querySelector('.chart-information-popup__data summary')?.textContent).toBe('Chart data');
    expect(ready.textContent).toContain('Chart ES504165');
  });

  it('has every phrase it shows in Spanish', () => {
    const missing = [...asked].filter((key) => key && !(key in esPhrases));
    expect(missing).toEqual([]);
  });
});
