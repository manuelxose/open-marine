import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import Database from 'better-sqlite3';
import { convertS57, encTileMetadata, maxZoomForScale, normalizeEncProperties } from './s57-convert.js';
import { S57_CLASS_BY_CODE } from './s57-layers.js';

type Field = [tag: string, data: Buffer];

const bytes = (...parts: Array<['u8' | 'u16' | 'u32' | 'i32', number] | string>): Buffer => Buffer.concat(parts.map((part) => {
  if (typeof part === 'string') return Buffer.from(part, 'latin1');
  const [type, value] = part;
  const buffer = Buffer.alloc(type === 'u8' ? 1 : type === 'u16' ? 2 : 4);
  if (type === 'u8') buffer.writeUInt8(value);
  else if (type === 'u16') buffer.writeUInt16LE(value);
  else if (type === 'u32') buffer.writeUInt32LE(value);
  else buffer.writeInt32LE(value);
  return buffer;
}));

const record = (fields: Field[]): Buffer => {
  const data = fields.map(([, content]) => Buffer.concat([content, Buffer.from([0x1e])]));
  let position = 0;
  const directory = fields.map(([tag], index) => {
    const entry = `${tag}${String(data[index]!.length).padStart(5, '0')}${String(position).padStart(5, '0')}`;
    position += data[index]!.length;
    return entry;
  }).join('');
  const base = 24 + directory.length + 1;
  const leader = `${String(base + position).padStart(5, '0')} D     ${String(base).padStart(5, '0')}   5504`;
  return Buffer.concat([Buffer.from(`${leader}${directory}\x1e`, 'latin1'), ...data]);
};

const identification = (update: number): Field =>
  ['DSID', bytes(['u8', 10], ['u32', 1], ['u8', 1], ['u8', 5], `TEST0001.000\x1f3\x1f${update}\x1f2026010120260102`)];
const coordinates = (points: number[][]): Field =>
  ['SG2D', bytes(...points.flatMap(([lon, lat]) => [['i32', lat! * 1e7], ['i32', lon! * 1e7]] as Array<['i32', number]>))];
const vector = (type: number, id: number, fields: Field[]): Buffer =>
  record([['VRID', bytes(['u8', type], ['u32', id], ['u16', 1], ['u8', 1])], ...fields]);
const feature = (id: number, primitive: number, code: number, instruction: number, fields: Field[]): Buffer =>
  record([['FRID', bytes(['u8', 100], ['u32', id], ['u8', primitive], ['u8', 2], ['u16', code], ['u16', 1], ['u8', instruction])], ...fields]);
const attribute = (code: number, value: string): Field => ['ATTF', bytes(['u16', code], `${value}\x1f`)];
const pointsTo = (type: number, id: number): Field => ['FSPT', bytes(['u8', type], ['u32', id], ['u8', 1], ['u8', 1], ['u8', 2])];

const DRVAL1 = 87;
/** A depth area of 0.1° by 0.1° with one sounding. */
const baseCell = Buffer.concat([
  record([identification(0)]),
  record([['DSPM', bytes(['u8', 20], ['u32', 1], ['u8', 2], ['u8', 17], ['u8', 23], ['u32', 22_000], ['u8', 1], ['u8', 1], ['u8', 1], ['u8', 1], ['u32', 1e7], ['u32', 10])]]),
  vector(120, 1, [coordinates([[-9, 42]])]),
  vector(130, 2, [
    ['VRPT', bytes(['u8', 120], ['u32', 1], ['u8', 255], ['u8', 255], ['u8', 1], ['u8', 255], ['u8', 120], ['u32', 1], ['u8', 255], ['u8', 255], ['u8', 2], ['u8', 255])],
    coordinates([[-8.9, 42], [-8.9, 42.1], [-9, 42.1]]),
  ]),
  vector(110, 3, [['SG3D', bytes(['i32', 42.05e7], ['i32', -8.95e7], ['i32', 74])]]),
  feature(1, 3, 42, 1, [attribute(DRVAL1, '5'), pointsTo(130, 2)]),
  feature(2, 1, 129, 1, [pointsTo(110, 3)]),
]);
/** Update 1: the area is shallower than charted. */
const update = Buffer.concat([record([identification(1)]), feature(1, 3, 42, 3, [attribute(DRVAL1, '2')])]);

const folder = (files: Record<string, Buffer>): string => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omi-s57-'));
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(directory, name), content);
  return directory;
};

test('convertS57 applies the updates and writes tiles, hazard index and manifest', () => {
  const directory = folder({ 'TEST0001.000': baseCell, 'TEST0001.001': update, 'CATALOG.031': Buffer.from('not a chart') });
  const target = path.join(directory, 'out', 'chart.mbtiles');
  fs.mkdirSync(path.dirname(target));
  convertS57({ chartId: 'test', label: 'Test', source: directory, target });

  const tiles = new Database(target, { readonly: true });
  const metadata = Object.fromEntries((tiles.prepare('SELECT name, value FROM metadata').all() as Array<{ name: string; value: string }>)
    .map(({ name, value }) => [name, value]));
  assert.equal(metadata['bounds'], '-9,42,-8.9,42.1');
  assert.equal(metadata['enc_compilation_scale'], '22000');
  const tile = tiles.prepare('SELECT tile_data AS data FROM tiles ORDER BY zoom_level DESC LIMIT 1').get() as { data: Buffer };
  assert.match(zlib.gunzipSync(tile.data).toString('latin1'), /depth_areas/);
  tiles.close();

  const index = new Database(`${target}.enc-index.sqlite`, { readonly: true });
  const rows = index.prepare('SELECT object_class AS objectClass, geometry_json AS geometry, properties_json AS properties FROM enc_features ORDER BY id')
    .all() as Array<{ objectClass: string; geometry: string; properties: string }>;
  index.close();
  assert.deepEqual(rows.map((row) => row.objectClass), ['DEPARE', 'SOUNDG']);
  assert.equal(JSON.parse(rows[0]!.properties).drval1, 2, 'the updated depth');
  assert.deepEqual(JSON.parse(rows[0]!.geometry).coordinates, [[[-9, 42], [-8.9, 42], [-8.9, 42.1], [-9, 42.1], [-9, 42]]]);
  assert.equal(JSON.parse(rows[1]!.properties).depth, 7.4);

  const manifest = JSON.parse(fs.readFileSync(`${target}.enc-manifest.json`, 'utf8'));
  assert.deepEqual(manifest.cell, { edition: 3, update: 1, updateDate: '20260101', issueDate: '20260102', compilationScale: 22_000 });
  assert.equal(manifest.sourceCell, 'TEST0001.000');
});

test('convertS57 refuses a chart with a missing update, an encrypted one and an empty package', () => {
  const convert = (source: string): void =>
    convertS57({ chartId: 'test', label: 'Test', source, target: path.join(source, 'chart.mbtiles') });
  assert.throws(() => convert(folder({ 'TEST0001.000': baseCell, 'TEST0001.002': update })), /expected \.001/);
  assert.throws(() => convert(folder({ 'TEST0001.000': Buffer.alloc(200, 0xa7) })), /not an open S-57 chart/);
  assert.throws(() => convert(folder({ 'README.TXT': Buffer.from('a'), 'CATALOG.031': Buffer.from('b') })), /No S-57/);
});

test('the classes chart symbology needs are mapped, dredged areas as water', () => {
  const layers = new Map([...S57_CLASS_BY_CODE.values()].map(({ objectClass, layer }) => [objectClass, layer]));
  for (const objectClass of [
    'BCNLAT', 'BCNCAR', 'BCNISD', 'BCNSAW', 'BCNSPP', 'BOYISD', 'RESARE', 'CBLSUB', 'CBLOHD', 'PIPSOL',
    'FAIRWY', 'NAVLNE', 'RECTRC', 'MORFAC', 'BRIDGE', 'CAUSWY', 'DMPGRD', 'SBDARE', 'DAYMAR', 'TOPMAR',
    'FOGSIG', 'RADSTA',
  ]) {
    assert.ok(layers.has(objectClass), `${objectClass} is mapped`);
  }
  assert.equal(layers.get('DRGARE'), 'depth_areas');
  assert.equal(S57_CLASS_BY_CODE.get(17003)?.objectClass, 'DEPARE', 'inland depth area');
});

test('maxZoomForScale follows the detail of the chart', () => {
  assert.deepEqual([5_000, 45_000, 1_500_000, undefined].map(maxZoomForScale), [16, 15, 10, 16]);
});

test('normalizeEncProperties turns single values into numbers and keeps lists and names', () => {
  const properties = normalizeEncProperties({ colour: '3,1,3', boyshp: '2', catspm: '9,19', scamin: '22000', objnam: '12' });
  assert.deepEqual(properties, { colour: '3,1,3', boyshp: 2, catspm: '9,19', scamin: 22_000, objnam: '12' });
});

test('encTileMetadata gives the UI the compilation scale and the contour values in order', () => {
  assert.deepEqual(encTileMetadata({ compilationScale: 12000 }, new Set([10, 1.8])), {
    enc_compilation_scale: '12000',
    enc_depth_contours: '1.8,10',
  });
  assert.deepEqual(encTileMetadata({}, new Set()), {});
});
