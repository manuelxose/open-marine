import fs from 'node:fs/promises';
import path from 'node:path';
import type { BoundingBox } from '../marine-environment/domain/marine-field.js';
import type { TideExtreme, TideStation, TideWindow } from '../types/environment.types.js';

const IHM_TIDE_URL = 'https://ideihm.covam.es/api-ihm/getmarea';
const METEOGALICIA_TIDE_URL = 'https://servizos.meteogalicia.gal/mgrss/predicion/rssMareas.action';
const NOAA_STATIONS_URL = 'https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions';
const NOAA_DATA_URL = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';
export const VIGO_STATION_ID = 'ihm:29';
const HEADERS = { 'User-Agent': 'OpenMarine-ChartEngine/0.1.0' };
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const PREDICTION_TTL_MS = 12 * HOUR_MS;
const STATION_LIST_TTL_MS = 7 * DAY_MS;
const CURVE_STEP_MS = 10 * 60_000;
const MAX_STATIONS = 300;
const STATION_ID = /^(ihm:\d{1,4}|noaa:[A-Za-z0-9]{1,12})$/;

type FetchLike = typeof fetch;
type Freshness = { state: TideWindow['state']; fetchedAt: string };
type Predictions = { extremes: TideExtreme[]; attribution: string };

export class TideStationNotFoundError extends Error {}

export class TideService {
  constructor(
    private readonly cacheDir: string,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly onWrite: () => void = () => {},
  ) {}

  /** Stations of every source inside the box, nearest to its centre first; a failed source is reported, not fatal. */
  async stations(bbox: BoundingBox): Promise<{ stations: TideStation[]; errors: string[] }> {
    const lists = await Promise.allSettled([this.ihmStations(), this.noaaStations()]);
    const [west, south, east, north] = bbox;
    const cx = (west + east) / 2;
    const cy = (south + north) / 2;
    const stations = lists
      .flatMap((list) => (list.status === 'fulfilled' ? list.value : []))
      .filter((s) => s.longitude >= west && s.longitude <= east && s.latitude >= south && s.latitude <= north)
      .sort((a, b) => Math.hypot(a.longitude - cx, a.latitude - cy) - Math.hypot(b.longitude - cx, b.latitude - cy))
      .slice(0, MAX_STATIONS);
    return { stations, errors: lists.flatMap((list) => (list.status === 'rejected' ? [message(list.reason)] : [])) };
  }

  /** Highs, lows and a height curve for [from, from + hours]; times are UTC. */
  async window(stationId: string, fromMs: number, hours: number): Promise<TideWindow> {
    if (!STATION_ID.test(stationId)) throw new TideStationNotFoundError(`Unknown tide station ${stationId}`);
    const [source, code] = stationId.split(':') as ['ihm' | 'noaa', string];
    const station = (source === 'ihm' ? await this.ihmStations() : await this.noaaStations()).find((s) => s.id === stationId);
    if (!station) throw new TideStationNotFoundError(`Unknown tide station ${stationId}`);

    const toMs = fromMs + hours * HOUR_MS;
    // Half a tidal cycle either side so the curve has an extreme before `from` and after `to`.
    const startMs = fromMs - 12 * HOUR_MS;
    const endMs = toMs + 12 * HOUR_MS;
    const parts = source === 'ihm'
      ? await Promise.all(utcDates(startMs, endMs).map((date) => this.ihmDay(code, date)))
      : [await this.noaaPredictions(code, startMs, endMs)];
    const extremes = [...new Map(parts.flatMap((part) => part.value.extremes).map((e) => [e.at, e])).values()]
      .filter((e) => Date.parse(e.at) >= startMs && Date.parse(e.at) <= endMs)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const worst = parts.find((part) => part.state === 'stale') ?? parts.find((part) => part.state === 'cached') ?? parts[0]!;
    return {
      station,
      datum: source === 'ihm' ? 'Chart datum (IHM)' : 'MLLW',
      from: new Date(fromMs).toISOString(),
      to: new Date(toMs).toISOString(),
      extremes,
      curve: tideCurve(extremes, fromMs, toMs, CURVE_STEP_MS),
      state: worst.state,
      fetchedAt: parts.map((part) => part.fetchedAt).sort()[0]!,
      attribution: [...new Set(parts.map((part) => part.value.attribution))].join(' · '),
    };
  }

  private async ihmStations(): Promise<TideStation[]> {
    const { value } = await this.cached('ihm-stations.json', STATION_LIST_TTL_MS, async () => {
      const response = await this.fetchImpl(`${IHM_TIDE_URL}?request=getlist&format=json`, { headers: HEADERS });
      if (!response.ok) throw new Error(`IHM station list returned ${response.status}`);
      return parseIhmStations(await response.json());
    });
    return value;
  }

  private async noaaStations(): Promise<TideStation[]> {
    const { value } = await this.cached('noaa-stations.json', STATION_LIST_TTL_MS, async () => {
      const response = await this.fetchImpl(NOAA_STATIONS_URL, { headers: HEADERS });
      if (!response.ok) throw new Error(`NOAA station list returned ${response.status}`);
      return parseNoaaStations(await response.json());
    });
    return value;
  }

  /** One IHM day; Vigo falls back to MeteoGalicia when IHM is down. */
  private ihmDay(code: string, date: string): Promise<{ value: Predictions } & Freshness> {
    return this.cached(`ihm-${code}-${date}.json`, PREDICTION_TTL_MS, async () => {
      let ihmError: string;
      try {
        const response = await this.fetchImpl(`${IHM_TIDE_URL}?request=gettide&id=${code}&date=${date.replaceAll('-', '')}`, { headers: HEADERS });
        if (!response.ok) throw new Error(`IHM tide API returned ${response.status}`);
        return { extremes: parseIhmTideResponse(await response.text()), attribution: 'Instituto Hidrografico de la Marina (IHM)' };
      } catch (error) {
        ihmError = message(error);
        if (`ihm:${code}` !== VIGO_STATION_ID) throw error;
      }
      try {
        const [year, month, day] = date.split('-');
        const query = new URLSearchParams({ data: `${day}/${month}/${year}`, idPorto: '3', request_locale: 'es' });
        const response = await this.fetchImpl(`${METEOGALICIA_TIDE_URL}?${query}`, { headers: HEADERS });
        if (!response.ok) throw new Error(`MeteoGalicia tide API returned ${response.status}`);
        return { extremes: parseMeteoGaliciaTideResponse(await response.text()), attribution: 'MeteoGalicia (Xunta de Galicia)' };
      } catch (error) {
        throw new Error(`Tide providers returned errors: IHM: ${ihmError}; MeteoGalicia: ${message(error)}`);
      }
    });
  }

  private noaaPredictions(code: string, startMs: number, endMs: number): Promise<{ value: Predictions } & Freshness> {
    const begin = utcDates(startMs, startMs)[0]!;
    const days = Math.ceil((endMs - Date.parse(`${begin}T00:00:00Z`)) / DAY_MS);
    return this.cached(`noaa-${code}-${begin}-${days}d.json`, PREDICTION_TTL_MS, async () => {
      const query = new URLSearchParams({
        product: 'predictions', datum: 'MLLW', station: code, begin_date: begin.replaceAll('-', ''), range: String(days * 24),
        time_zone: 'gmt', units: 'metric', interval: 'hilo', format: 'json', application: 'OpenMarine',
      });
      const response = await this.fetchImpl(`${NOAA_DATA_URL}?${query}`, { headers: HEADERS });
      if (!response.ok) throw new Error(`NOAA CO-OPS returned ${response.status}`);
      return { extremes: parseNoaaPredictions(await response.json()), attribution: 'NOAA CO-OPS' };
    });
  }

  /** Disk cache with a TTL; when the source fails an expired copy is served as stale. */
  private async cached<T>(name: string, ttlMs: number, load: () => Promise<T>): Promise<{ value: T } & Freshness> {
    const file = path.join(this.cacheDir, 'tides', name);
    const entry = await fs.readFile(file, 'utf8').then((text) => JSON.parse(text) as { fetchedAt: string; value: T }).catch(() => null);
    if (entry && Date.now() - Date.parse(entry.fetchedAt) <= ttlMs) return { ...entry, state: 'cached' };
    try {
      const fresh = { fetchedAt: new Date().toISOString(), value: await load() };
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, `${JSON.stringify(fresh)}\n`, 'utf8');
      this.onWrite();
      return { ...fresh, state: 'forecast' };
    } catch (error) {
      if (entry) return { ...entry, state: 'stale' };
      throw error;
    }
  }
}

/** Height between consecutive extremes by cosine interpolation; no samples outside the known extremes. */
export const tideHeightAt = (extremes: TideExtreme[], ms: number): number | null => {
  const next = extremes.findIndex((e) => Date.parse(e.at) > ms);
  if (next <= 0) return null;
  const a = extremes[next - 1]!;
  const b = extremes[next]!;
  const t0 = Date.parse(a.at);
  const phase = (ms - t0) / (Date.parse(b.at) - t0);
  return a.heightMeters + (b.heightMeters - a.heightMeters) * (1 - Math.cos(Math.PI * phase)) / 2;
};

export const tideCurve = (extremes: TideExtreme[], fromMs: number, toMs: number, stepMs: number): TideWindow['curve'] => {
  const curve: TideWindow['curve'] = [];
  for (let ms = fromMs; ms <= toMs; ms += stepMs) {
    const height = tideHeightAt(extremes, ms);
    if (height !== null) curve.push({ at: new Date(ms).toISOString(), heightMeters: Math.round(height * 1000) / 1000 });
  }
  return curve;
};

/** IHM `gettide` plain text. Its times are UTC (checked against MeteoGalicia's local times in winter and summer). */
export const parseIhmTideResponse = (text: string): TideExtreme[] => {
  const date = text.match(/^fecha:\s*(\d{4}-\d{2}-\d{2})\s*$/mi)?.[1];
  if (!date) throw new Error('Invalid IHM tide response: missing fecha');
  const extremes = [...text.matchAll(/^(\d{2}:\d{2})\s+(-?[0-9]+(?:\.[0-9]+)?)\s+(pleamar|bajamar)\s*$/gmi)].map((match) => ({
    at: new Date(`${date}T${match[1]}:00Z`).toISOString(),
    heightMeters: Number.parseFloat(match[2]!),
    type: match[3]!.toLowerCase() === 'pleamar' ? 'high' as const : 'low' as const,
  }));
  if (extremes.length === 0) throw new Error('Invalid IHM tide response: no tide events');
  return extremes;
};

/** MeteoGalicia RSS; its times are local Madrid time. */
export const parseMeteoGaliciaTideResponse = (text: string): TideExtreme[] => {
  const dateMatch = text.match(/<Mareas:dataPredicion\b[^>]*>(\d{2})\/(\d{2})\/(\d{4})<\/Mareas:dataPredicion>/i);
  if (!dateMatch) throw new Error('Invalid MeteoGalicia tide response: missing date');
  const date = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;
  const extremes = [...text.matchAll(/<Mareas:mareas\b([^>]*)\/>/gi)].map((match) => {
    const attribute = (name: string): string => {
      const value = (match[1] ?? '').match(new RegExp(`\\b${name}="([^"]+)"`, 'i'))?.[1];
      if (!value) throw new Error(`Invalid MeteoGalicia tide response: missing ${name}`);
      return value;
    };
    return {
      at: new Date(zonedTimeToUtc(date, attribute('hora'), 'Europe/Madrid')).toISOString(),
      heightMeters: Number.parseFloat(attribute('altura').replace(',', '.')),
      type: attribute('idTipoMarea') === '1' ? 'high' as const : 'low' as const,
    };
  });
  if (extremes.length === 0 || extremes.some((e) => !Number.isFinite(e.heightMeters))) {
    throw new Error('Invalid MeteoGalicia tide response: no valid tide events');
  }
  return extremes;
};

export const parseIhmStations = (body: unknown): TideStation[] => {
  const ports = (body as { estaciones?: { puertos?: Array<Record<string, string>> } })?.estaciones?.puertos;
  if (!Array.isArray(ports)) throw new Error('Invalid IHM station list');
  return ports
    .map((p) => ({ id: `ihm:${p['id']}`, source: 'ihm' as const, name: String(p['puerto'] ?? ''), latitude: Number(p['lat']), longitude: Number(p['lon']) }))
    .filter((s) => STATION_ID.test(s.id) && Number.isFinite(s.latitude) && Number.isFinite(s.longitude));
};

export const parseNoaaStations = (body: unknown): TideStation[] => {
  const stations = (body as { stations?: Array<Record<string, unknown>> })?.stations;
  if (!Array.isArray(stations)) throw new Error('Invalid NOAA station list');
  return stations
    .map((s) => ({
      id: `noaa:${String(s['id'])}`,
      source: 'noaa' as const,
      name: s['state'] ? `${String(s['name'])}, ${String(s['state'])}` : String(s['name']),
      latitude: Number(s['lat']),
      longitude: Number(s['lng']),
    }))
    .filter((s) => STATION_ID.test(s.id) && Number.isFinite(s.latitude) && Number.isFinite(s.longitude));
};

export const parseNoaaPredictions = (body: unknown): TideExtreme[] => {
  const { predictions, error } = (body ?? {}) as { predictions?: Array<{ t: string; v: string; type: string }>; error?: { message?: string } };
  if (!Array.isArray(predictions)) throw new Error(`NOAA CO-OPS: ${error?.message ?? 'no predictions'}`);
  return predictions.map((p) => ({
    at: new Date(`${p.t.replace(' ', 'T')}:00Z`).toISOString(),
    heightMeters: Number.parseFloat(p.v),
    type: p.type === 'H' ? 'high' as const : 'low' as const,
  })).filter((e) => Number.isFinite(e.heightMeters) && !Number.isNaN(Date.parse(e.at)));
};

/** Wall-clock time in a zone → UTC ms (Intl only; re-checks the offset across DST changes). */
export const zonedTimeToUtc = (date: string, time: string, timeZone: string): number => {
  const offset = (ms: number): number => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(new Date(ms));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute')) - ms;
  };
  const wall = Date.parse(`${date}T${time}:00Z`);
  const first = wall - offset(wall);
  return wall - offset(first);
};

const utcDates = (startMs: number, endMs: number): string[] => {
  const dates: string[] = [];
  for (let ms = Math.floor(startMs / DAY_MS) * DAY_MS; ms <= endMs; ms += DAY_MS) dates.push(new Date(ms).toISOString().slice(0, 10));
  return dates;
};

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
