import type { LanguageService } from '../../../core/services/language.service';
import type { IhmFeatureInfoFeature } from '../../../data-access/chart/chart-engine-api.service';
import { formatCoordinate } from '../../../core/formatting/formatters';

type Language = Pick<LanguageService, 'translate' | 'getCurrentLanguage'>;
export type ChartInformationSeverity = 'normal' | 'caution' | 'danger';

export type ChartInformationState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; features: IhmFeatureInfoFeature[]; disclaimer: string };

export interface ChartInformationFact {
  label: string;
  value: string;
}

export interface ChartInformationDetails {
  title: string;
  kind: 'depth' | 'hazard' | 'land' | 'object' | 'empty';
  /** The answer at a glance: the depth here, and how it compares with the safety depth. */
  hero: { value: string; unit: string; state: string; severity: ChartInformationSeverity } | null;
  /** What the chart says about the main object, without what the hero already shows. */
  facts: ChartInformationFact[];
  /** Other objects at this point that have something to say. */
  objects: Array<{ title: string; facts: ChartInformationFact[] }>;
  /** Other objects here that carry no useful attribute, by name. */
  alsoHere: string[];
  /** Survey quality, dates, variation and buoyage of the chart cell. */
  chartData: ChartInformationFact[];
  cell: string | null;
}

type ObjectGroup = 'depth' | 'hazard' | 'land';

/** S-57 object classes by acronym. Unknown classes keep the title the chart service sent. */
const OBJECTS: Record<string, { title: string; group?: ObjectGroup }> = {
  SOUNDG: { title: 'Sounding', group: 'depth' },
  DEPARE: { title: 'Depth area', group: 'depth' },
  DRGARE: { title: 'Dredged area', group: 'depth' },
  DEPCNT: { title: 'Depth contour' },
  WRECKS: { title: 'Wreck', group: 'hazard' },
  OBSTRN: { title: 'Obstruction', group: 'hazard' },
  UWTROC: { title: 'Underwater rock', group: 'hazard' },
  LNDARE: { title: 'Land', group: 'land' },
  BUAARE: { title: 'Built-up area', group: 'land' },
  LNDRGN: { title: 'Land region', group: 'land' },
  COALNE: { title: 'Coastline' },
  SLCONS: { title: 'Shoreline construction' },
  PONTON: { title: 'Pontoon' },
  BOYLAT: { title: 'Lateral buoy' },
  BOYCAR: { title: 'Cardinal buoy' },
  BOYISD: { title: 'Isolated danger buoy' },
  BOYSAW: { title: 'Safe water buoy' },
  BOYSPP: { title: 'Special buoy' },
  BCNLAT: { title: 'Lateral beacon' },
  BCNCAR: { title: 'Cardinal beacon' },
  BCNSPP: { title: 'Special beacon' },
  LIGHTS: { title: 'Navigation light' },
  LITFLT: { title: 'Light float' },
  LNDMRK: { title: 'Landmark' },
  MARCUL: { title: 'Fish farm' },
  SBDARE: { title: 'Seabed' },
  PRCARE: { title: 'Precautionary area' },
  ACHARE: { title: 'Anchorage area' },
  RESARE: { title: 'Restricted area' },
  CTNARE: { title: 'Caution area' },
  FAIRWY: { title: 'Fairway' },
  NAVLNE: { title: 'Navigation line' },
  RECTRC: { title: 'Recommended track' },
  TSSLPT: { title: 'Traffic lane' },
  CBLSUB: { title: 'Submarine cable' },
  PIPSOL: { title: 'Submarine pipeline' },
  MORFAC: { title: 'Mooring' },
  HRBFAC: { title: 'Harbour facility' },
  BRIDGE: { title: 'Bridge' },
  SEAARE: { title: 'Sea area' },
};

/** Attributes worth showing, by acronym. Display-only ones (SCAMIN, record and source codes) are left out. */
const ATTRIBUTES: Record<string, { label: string; unit?: string }> = {
  VALSOU: { label: 'Depth', unit: 'm' },
  DRVAL1: { label: 'Minimum depth', unit: 'm' },
  DRVAL2: { label: 'Maximum depth', unit: 'm' },
  VALDCO: { label: 'Contour depth', unit: 'm' },
  OBJNAM: { label: 'Name' },
  NOBJNM: { label: 'Name' },
  INFORM: { label: 'Information' },
  NINFOM: { label: 'Information' },
  NATSUR: { label: 'Seabed' },
  WATLEV: { label: 'Water level' },
  QUASOU: { label: 'Sounding quality' },
  CATWRK: { label: 'Wreck category' },
  CATOBS: { label: 'Obstruction category' },
  COLOUR: { label: 'Colour' },
  BOYSHP: { label: 'Buoy shape' },
  CATLAM: { label: 'Lateral mark' },
  CATCAM: { label: 'Cardinal mark' },
  LITCHR: { label: 'Light character' },
  SIGGRP: { label: 'Light group' },
  SIGPER: { label: 'Period', unit: 's' },
  VALNMR: { label: 'Light range', unit: 'NM' },
  HEIGHT: { label: 'Height', unit: 'm' },
  ORIENT: { label: 'Orientation', unit: '°' },
  RESTRN: { label: 'Restriction' },
  CATMFA: { label: 'Farm type' },
  CATZOC: { label: 'Data quality' },
};

const HIDDEN_ATTRIBUTES = new Set(['SCAMIN', 'SORIND', 'SORDAT', 'RECDAT', 'RECIND', 'SURSTA', 'SUREND']);

/** Frequent attribute values, which the IHM service sends in English. */
const VALUES: Record<string, { label: string }> = {
  mud: { label: 'mud' },
  sand: { label: 'sand' },
  gravel: { label: 'gravel' },
  rock: { label: 'rock' },
  stone: { label: 'stone' },
  shells: { label: 'shells' },
  clay: { label: 'clay' },
  silt: { label: 'silt' },
  weed: { label: 'weed' },
  'always under water/submerged': { label: 'always submerged' },
  'covers and uncovers': { label: 'covers and uncovers' },
  awash: { label: 'awash' },
  'partly submerged at high water': { label: 'partly submerged at high water' },
  red: { label: 'red' },
  green: { label: 'green' },
  yellow: { label: 'yellow' },
  black: { label: 'black' },
  white: { label: 'white' },
  'port-hand lateral mark': { label: 'port-hand lateral mark' },
  'starboard-hand lateral mark': { label: 'starboard-hand lateral mark' },
};

/** CATZOC zone of confidence → how far its depths can be trusted. */
const ZONE_OF_CONFIDENCE: Record<string, { label: string }> = {
  A1: { label: 'high accuracy' },
  A2: { label: 'high accuracy' },
  B: { label: 'medium accuracy' },
  C: { label: 'low accuracy' },
  D: { label: 'poor accuracy' },
  U: { label: 'not assessed' },
};

const attribute = (feature: IhmFeatureInfoFeature, acronym: string): string | null =>
  feature.attributes.find((candidate) => candidate.acronym === acronym)?.value ?? null;

const numeric = (feature: IhmFeatureInfoFeature, acronym: string): number | null => {
  const value = Number(attribute(feature, acronym));
  return attribute(feature, acronym) !== null && Number.isFinite(value) ? value : null;
};

/** "20 (1)" style values carry the S-57 code in brackets: the reader needs only the text. */
const withoutCodes = (value: string): string => value.replace(/\s*\(\d+\)/g, '').trim();

const formatDepth = (meters: number): string =>
  Number.isInteger(meters) ? String(meters) : meters.toFixed(1);

/** "20250726" → "2025-07-26". */
const formatDate = (value: string | null): string | null =>
  value && /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : value;

export const chartInformationDetails = (
  features: IhmFeatureInfoFeature[],
  language: Language,
  safetyDepth: number | null = null,
): ChartInformationDetails => {
  const t = language.translate.bind(language);
  const objectOf = (feature: IhmFeatureInfoFeature) => (feature.objectClass ? OBJECTS[feature.objectClass] : undefined);
  const titleOf = (feature: IhmFeatureInfoFeature) => {
    const known = objectOf(feature);
    return known ? t(known.title) : feature.title;
  };
  const translateValue = (value: string) => withoutCodes(value)
    .split(/\s*,\s*/)
    .map((part) => {
      const known = VALUES[part.toLowerCase()];
      return known ? t(known.label) : part;
    })
    .join(', ');
  const factsOf = (feature: IhmFeatureInfoFeature, consumed: string[] = []): ChartInformationFact[] =>
    feature.attributes.flatMap((item) => {
      if (item.acronym && (HIDDEN_ATTRIBUTES.has(item.acronym) || consumed.includes(item.acronym))) return [];
      if (!item.value.trim()) return [];
      const known = item.acronym ? ATTRIBUTES[item.acronym] : undefined;
      const value = translateValue(item.value);
      return [{
        label: known ? t(known.label) : item.label,
        value: known?.unit && Number.isFinite(Number(value)) ? `${formatDepth(Number(value))} ${known.unit}` : value,
      }];
    });

  const primary = features.filter((feature) => feature.kind === 'feature');
  const context = features.filter((feature) => feature.kind === 'context');
  const cell = features.find((feature) => feature.cell)?.cell ?? null;
  const chartData = chartDataOf(context, t);
  if (primary.length === 0) {
    return { title: t('Nothing charted here'), kind: 'empty', hero: null, facts: [], objects: [], alsoHere: [], chartData, cell };
  }

  const hazard = primary.find((feature) => objectOf(feature)?.group === 'hazard');
  const sounding = primary.find((feature) => feature.objectClass === 'SOUNDG' && numeric(feature, 'VALSOU') !== null)
    ?? (hazard && numeric(hazard, 'VALSOU') !== null ? hazard : undefined);
  const area = primary.find((feature) => objectOf(feature)?.group === 'depth' && numeric(feature, 'DRVAL1') !== null);
  const land = primary.find((feature) => feature.objectClass === 'LNDARE')
    ?? primary.find((feature) => objectOf(feature)?.group === 'land');

  const minimum = sounding ? numeric(sounding, 'VALSOU') : area ? numeric(area, 'DRVAL1') : null;
  const maximum = !sounding && area ? numeric(area, 'DRVAL2') : null;
  const depthState = (): { state: string; severity: ChartInformationSeverity } => {
    if (hazard) return { state: t('Hazard'), severity: 'danger' };
    if (minimum !== null && minimum < 0) return { state: t('Dries'), severity: 'danger' };
    if (minimum !== null && safetyDepth !== null && minimum < safetyDepth) return { state: t('Below safety depth'), severity: 'caution' };
    if (minimum !== null && safetyDepth !== null) return { state: t('Above safety depth'), severity: 'normal' };
    return { state: t('Charted depth'), severity: 'normal' };
  };
  const hero = minimum !== null
    ? {
        value: maximum !== null ? `${formatDepth(minimum)}–${formatDepth(maximum)}` : formatDepth(minimum),
        unit: 'm',
        ...depthState(),
      }
    : hazard
      ? { value: '', unit: '', ...depthState() }
      : null;

  const main = hazard ?? sounding ?? area ?? land ?? primary[0]!;
  // Depth objects shown in the hero say nothing more; their depths are not repeated as facts.
  const consumed = (feature: IhmFeatureInfoFeature): string[] =>
    feature === sounding ? ['VALSOU'] : feature === area ? ['DRVAL1', 'DRVAL2'] : [];
  const others = primary.filter((feature) => feature !== main && !(feature === area && sounding));
  const objects: ChartInformationDetails['objects'] = [];
  const alsoHere: string[] = [];
  for (const feature of others) {
    const facts = factsOf(feature, consumed(feature));
    const title = titleOf(feature);
    if (facts.length > 0) objects.push({ title, facts });
    else if (feature !== area && !alsoHere.includes(title) && title !== titleOf(main)) alsoHere.push(title);
  }
  return {
    title: titleOf(main),
    kind: hazard ? 'hazard' : minimum !== null ? 'depth' : land ? 'land' : 'object',
    hero,
    facts: factsOf(main, consumed(main)),
    objects,
    alsoHere,
    chartData,
    cell,
  };
};

const chartDataOf = (context: IhmFeatureInfoFeature[], t: Language['translate']): ChartInformationFact[] => {
  const facts: ChartInformationFact[] = [];
  const quality = context.find((feature) => feature.objectClass === 'M_QUAL');
  const zone = quality ? attribute(quality, 'CATZOC') : null;
  const zoneCode = zone ? /\b(A1|A2|B|C|D|U)\b/.exec(withoutCodes(zone))?.[1] : undefined;
  if (zoneCode) facts.push({ label: t('Data quality'), value: `${zoneCode} · ${t(ZONE_OF_CONFIDENCE[zoneCode]!.label)}` });
  const start = quality ? attribute(quality, 'SURSTA')?.slice(0, 4) : undefined;
  const end = quality ? attribute(quality, 'SUREND')?.slice(0, 4) : undefined;
  if (start || end) facts.push({ label: t('Surveyed'), value: start && end && start !== end ? `${start}–${end}` : (end ?? start)! });
  const sourceDate = quality ? formatDate(attribute(quality, 'SORDAT')) : null;
  if (sourceDate) facts.push({ label: t('Source date'), value: sourceDate });
  const variation = context.find((feature) => feature.objectClass === 'MAGVAR');
  const degrees = variation ? Number(attribute(variation, 'VALMAG')) : Number.NaN;
  if (variation && Number.isFinite(degrees)) {
    const whole = Math.floor(Math.abs(degrees));
    const minutes = Math.round((Math.abs(degrees) - whole) * 60);
    const year = attribute(variation, 'RYRMGV');
    facts.push({
      label: t('Magnetic variation'),
      value: `${whole}°${String(minutes).padStart(2, '0')}′ ${degrees < 0 ? 'W' : 'E'}${year ? ` (${year})` : ''}`,
    });
    const annual = Number(attribute(variation, 'VALACM'));
    if (Number.isFinite(annual) && attribute(variation, 'VALACM') !== null) {
      facts.push({ label: t('Annual change'), value: `${Math.abs(annual)}′ ${annual < 0 ? 'W' : 'E'}` });
    }
  }
  const buoyage = context.find((feature) => feature.objectClass === 'M_NSYS');
  const system = buoyage ? attribute(buoyage, 'MARSYS') : null;
  if (system) facts.push({ label: t('Buoyage'), value: withoutCodes(system) });
  return facts;
};

const ICONS: Record<ChartInformationDetails['kind'], string> = {
  depth: '≋',
  hazard: '⚠',
  land: '▲',
  object: '◎',
  empty: '◌',
};

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const factGrid = (facts: ChartInformationFact[]): HTMLElement => {
  const grid = element('div', 'environment-feature-popup__metrics');
  for (const fact of facts) {
    const card = element('div', 'environment-feature-popup__metric');
    card.append(element('span', undefined, fact.label), element('strong', undefined, fact.value));
    grid.append(card);
  }
  return grid;
};

/** The popup's content for a point of the chart: loading, failed, or what the chart says there. */
export const createChartInformationContent = (
  lngLat: [number, number],
  state: ChartInformationState,
  language: Language,
  safetyDepth: number | null = null,
): HTMLElement => {
  const t = language.translate.bind(language);
  const details = state.status === 'ready' ? chartInformationDetails(state.features, language, safetyDepth) : null;
  const content = element('article', 'environment-feature-popup chart-information-popup');
  content.setAttribute('aria-live', 'polite');
  content.setAttribute('aria-busy', String(state.status === 'loading'));

  const header = element('header', 'environment-feature-popup__header');
  const icon = element(
    'span',
    `environment-feature-popup__icon chart-information-popup__icon chart-information-popup__icon--${details?.kind ?? state.status}`,
    details ? ICONS[details.kind] : state.status === 'error' ? '!' : '…',
  );
  icon.setAttribute('aria-hidden', 'true');
  const heading = element('div');
  heading.append(
    element('span', 'environment-feature-popup__eyebrow', t('Chart at this point')),
    element('strong', undefined, details?.title
      ?? (state.status === 'error' ? t('Chart information unavailable') : t('Reading the chart…'))),
    element('span', 'environment-feature-popup__position', `${formatCoordinate(lngLat[1], 'lat')} · ${formatCoordinate(lngLat[0], 'lon')}`),
  );
  header.append(icon, heading);
  content.append(header);

  if (!details) {
    content.append(element('p', 'chart-information-popup__message', state.status === 'error'
      ? t('The chart service did not answer. Tap the point again in a moment.')
      : t('Asking the official chart service about this point.')));
    return content;
  }

  const body = element('div', 'chart-information-popup__body');
  if (details.hero) {
    const hero = element('section', 'environment-feature-popup__hero');
    if (details.hero.value) {
      hero.append(
        element('span', 'environment-feature-popup__value', details.hero.value),
        element('span', 'environment-feature-popup__unit', details.hero.unit),
      );
    }
    hero.append(element(
      'span',
      `environment-feature-popup__state environment-feature-popup__state--${details.hero.severity}`,
      details.hero.state,
    ));
    body.append(hero);
  }
  if (details.facts.length > 0) body.append(factGrid(details.facts));
  for (const object of details.objects) {
    const section = element('section', 'chart-information-popup__object');
    section.append(element('h3', undefined, object.title), factGrid(object.facts));
    body.append(section);
  }
  if (details.alsoHere.length > 0) {
    const also = element('p', 'chart-information-popup__also');
    also.append(element('span', undefined, t('Also here')), document.createTextNode(details.alsoHere.join(' · ')));
    body.append(also);
  }
  if (details.kind === 'empty') {
    body.append(element('p', 'chart-information-popup__message', t('There are no chart objects to query at this point.')));
  }
  if (details.chartData.length > 0) {
    const data = element('details', 'chart-information-popup__data');
    data.append(element('summary', undefined, t('Chart data')));
    const list = element('dl');
    for (const fact of details.chartData) list.append(element('dt', undefined, fact.label), element('dd', undefined, fact.value));
    data.append(list);
    body.append(data);
  }
  content.append(body);

  const footer = element('footer', 'environment-feature-popup__footer chart-information-popup__footer');
  footer.append(
    element('span', undefined, details.cell ? `${t('Chart')} ${details.cell}` : t('Chart')),
    element('span', undefined, t(state.status === 'ready' ? state.disclaimer : '')),
  );
  content.append(footer);
  return content;
};
