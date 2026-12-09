import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  parseIhmTideResponse,
  parseMeteoGaliciaTideResponse,
  parseNoaaPredictions,
  tideCurve,
  tideHeightAt,
  TideService,
  TideStationNotFoundError,
  zonedTimeToUtc,
} from './tide.service.js';
import { parseBbox } from '../routes/tides.routes.js';

const ihmDay = (date: string) => `Datos de Marea\nid: 29\npuerto: Vigo\nlat: 42.240000\nlon: -8.730000\nfecha: ${date}\ndatos: 4\nhora altura tipo\n03:21 3.458 pleamar\n09:34 0.902 bajamar\n15:41 3.197 pleamar\n21:39 0.993 bajamar`;
const ihmStations = { estaciones: { puertos: [
  { id: '29', code: 'vigo', puerto: 'Vigo', lat: '42.240000', lon: '-8.730000' },
  { id: '30', code: 'baiona', puerto: 'Baiona', lat: '42.118333', lon: '-8.845000' },
  { id: '2', code: 'bilbao', puerto: 'Bilbao', lat: '43.368500', lon: '-3.069000' },
] } };
const meteoGaliciaBody = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:georss="http://www.georss.org/georss" xmlns:Mareas="Mareas"><channel><item>
<georss:point>42.233333587646484 -8.716667175292969</georss:point>
<Mareas:dataPredicion formato="dd/MM/yyyy">28/07/2026</Mareas:dataPredicion>
<Mareas:mareas id="0" estado="Pleamar" hora="04:13" altura="3,1" idTipoMarea="1" />
<Mareas:mareas id="1" estado="Bajamar" hora="10:11" altura="1,1" idTipoMarea="0" />
</item></channel></rss>`;

const tempCache = async (t: { after: (fn: () => Promise<void>) => void }) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'omi-tides-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
};

test('IHM times are UTC; MeteoGalicia local times are converted across DST', () => {
  const ihm = parseIhmTideResponse(ihmDay('2026-12-10'));
  assert.deepEqual(ihm[0], { at: '2026-12-10T03:21:00.000Z', heightMeters: 3.458, type: 'high' });
  assert.equal(ihm.length, 4);
  // July is CEST (UTC+2): 04:13 local is 02:13 UTC.
  const mg = parseMeteoGaliciaTideResponse(meteoGaliciaBody);
  assert.deepEqual(mg[0], { at: '2026-07-28T02:13:00.000Z', heightMeters: 3.1, type: 'high' });
  assert.equal(new Date(zonedTimeToUtc('2026-12-10', '04:20', 'Europe/Madrid')).toISOString(), '2026-12-10T03:20:00.000Z');
  assert.throws(() => parseIhmTideResponse('service unavailable'), /missing fecha/);
});

test('NOAA predictions parse GMT high/low and report upstream errors', () => {
  assert.deepEqual(parseNoaaPredictions({ predictions: [{ t: '2026-12-10 09:18', v: '1.43', type: 'H' }] }), [
    { at: '2026-12-10T09:18:00.000Z', heightMeters: 1.43, type: 'high' },
  ]);
  assert.throws(() => parseNoaaPredictions({ error: { message: 'No Predictions data was found' } }), /No Predictions/);
});

test('the curve is cosine-interpolated between extremes and empty outside them', () => {
  const extremes = parseIhmTideResponse(ihmDay('2026-12-10'));
  assert.equal(tideHeightAt(extremes, Date.parse('2026-12-10T03:21:00Z')), 3.458);
  const mid = (Date.parse('2026-12-10T03:21:00Z') + Date.parse('2026-12-10T09:34:00Z')) / 2;
  assert.ok(Math.abs(tideHeightAt(extremes, mid)! - (3.458 + 0.902) / 2) < 1e-9);
  assert.equal(tideHeightAt(extremes, Date.parse('2026-12-10T01:00:00Z')), null);
  const curve = tideCurve(extremes, Date.parse('2026-12-10T00:00:00Z'), Date.parse('2026-12-11T00:00:00Z'), 600_000);
  assert.equal(curve[0]?.at, '2026-12-10T03:30:00.000Z');
  assert.ok(curve.every((point) => point.heightMeters >= 0.902 && point.heightMeters <= 3.458));
});

test('stations are filtered to the box, nearest first, and a failing source is reported', async (t) => {
  const service = new TideService(await tempCache(t), (async (url: string | URL | Request) =>
    String(url).includes('ideihm')
      ? new Response(JSON.stringify(ihmStations), { status: 200 })
      : new Response('down', { status: 503 })) as typeof fetch);
  const result = await service.stations([-9.2, 42, -8.5, 42.5]);
  assert.deepEqual(result.stations.map((s) => s.id), ['ihm:29', 'ihm:30']);
  assert.match(result.errors[0]!, /NOAA station list returned 503/);
});

test('a window joins IHM days, caches them and serves them stale when IHM is down', async (t) => {
  const cacheDir = await tempCache(t);
  const urls: string[] = [];
  let up = true;
  const fetcher = (async (url: string | URL | Request) => {
    urls.push(String(url));
    if (String(url).includes('getlist')) return new Response(JSON.stringify(ihmStations), { status: 200 });
    if (!up) return new Response('down', { status: 500 });
    const date = String(url).match(/date=(\d{4})(\d{2})(\d{2})/)!;
    return new Response(ihmDay(`${date[1]}-${date[2]}-${date[3]}`), { status: 200 });
  }) as typeof fetch;

  const from = Date.parse('2026-12-10T00:00:00Z');
  const window = await new TideService(cacheDir, fetcher).window('ihm:30', from, 24);
  assert.equal(window.station.name, 'Baiona');
  assert.equal(window.state, 'forecast');
  // Dec 9, 10 and 11 cover 12 h either side of the day.
  assert.equal(urls.filter((url) => url.includes('gettide')).length, 3);
  assert.equal(window.extremes[0]?.at, '2026-12-09T15:41:00.000Z');
  assert.equal(window.curve[0]?.at, '2026-12-10T00:00:00.000Z');
  assert.equal(window.datum, 'Chart datum (IHM)');

  const cached = await new TideService(cacheDir, fetcher).window('ihm:30', from, 24);
  assert.equal(cached.state, 'cached');
  for (const file of await fs.readdir(path.join(cacheDir, 'tides'))) {
    if (!file.startsWith('ihm-30-')) continue;
    const entry = JSON.parse(await fs.readFile(path.join(cacheDir, 'tides', file), 'utf8'));
    await fs.writeFile(path.join(cacheDir, 'tides', file), JSON.stringify({ ...entry, fetchedAt: '2020-01-01T00:00:00.000Z' }));
  }
  up = false;
  assert.equal((await new TideService(cacheDir, fetcher).window('ihm:30', from, 24)).state, 'stale');
  await assert.rejects(new TideService(cacheDir, fetcher).window('ihm:999', from, 24), TideStationNotFoundError);
});

test('Vigo falls back to MeteoGalicia when IHM fails', async (t) => {
  const service = new TideService(await tempCache(t), (async (url: string | URL | Request) => {
    if (String(url).includes('getlist')) return new Response(JSON.stringify(ihmStations), { status: 200 });
    return String(url).includes('ideihm') ? new Response('down', { status: 500 }) : new Response(meteoGaliciaBody, { status: 200 });
  }) as typeof fetch);
  const window = await service.window('ihm:29', Date.parse('2026-07-28T00:00:00Z'), 12);
  assert.equal(window.attribution, 'MeteoGalicia (Xunta de Galicia)');
  assert.ok(window.extremes.some((e) => e.at === '2026-07-28T02:13:00.000Z'));
});

test('parseBbox accepts degrees in order only', () => {
  assert.deepEqual(parseBbox('-9.2,42,-8.5,42.5'), [-9.2, 42, -8.5, 42.5]);
  assert.equal(parseBbox('-8.5,42,-9.2,42.5'), null);
  assert.equal(parseBbox('a,b,c,d'), null);
  assert.equal(parseBbox(undefined), null);
});
