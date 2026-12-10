import { readIso8211, type Iso8211Record } from './iso8211.js';
import { S57_ATTRIBUTES } from './s57-attributes.js';

/** Edition, update and compilation scale of an S-57 cell, from its DSID and DSPM records. */
export interface EncCellInfo {
  edition?: number;
  update?: number;
  issueDate?: string;
  updateDate?: string;
  compilationScale?: number;
}

export type S57Geometry =
  | { type: 'Point'; coordinates: number[] }
  | { type: 'MultiPoint'; coordinates: number[][] }
  | { type: 'LineString'; coordinates: number[][] }
  | { type: 'MultiLineString'; coordinates: number[][][] }
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'MultiPolygon'; coordinates: number[][][][] };

export interface S57Feature {
  /** S-57 object class code (OBJL). */
  objectCode: number;
  geometry: S57Geometry;
  /** Attribute acronym in lower case → value as text; lists stay "1,3". */
  attributes: Record<string, string>;
}

interface VectorPointer { name: string; orientation: number; usage: number; topology: number }
interface VectorRecord { coordinates: Array<[y: number, x: number, z?: number]>; pointers: VectorPointer[] }
interface FeatureRecord { primitive: number; objectCode: number; attributes: Map<number, string>; pointers: VectorPointer[] }

const UNIT_TERMINATOR = 0x1f;
const INSERT = 1;
const DELETE = 2;
const ISOLATED_NODE = 110;
const REVERSE = 2;
const BEGIN_NODE = 1;
const END_NODE = 2;
const INTERIOR = 2;
/** An update writes this single character to remove an attribute. */
const DELETED_VALUE = '\x7f';

const field = (record: Iso8211Record, tag: string): Buffer | undefined =>
  record.fields.find((candidate) => candidate.tag === tag)?.data;

/** Reads the pairs of code and text of ATTF (Latin-1) and NATF (UCS-2 at lexical level 2). */
const readAttributes = (field: Buffer, wide: boolean): Array<[number, string]> => {
  const step = wide ? 2 : 1;
  const data = wide && field.at(-2) === 0x1e && field.at(-1) === 0 ? field.subarray(0, -2) : field;
  const result: Array<[number, string]> = [];
  for (let offset = 0; offset + 2 <= data.length;) {
    const code = data.readUInt16LE(offset);
    offset += 2;
    const start = offset;
    while (offset < data.length && !(data[offset] === UNIT_TERMINATOR && (!wide || data[offset + 1] === 0))) offset += step;
    result.push([code, data.toString(wide ? 'utf16le' : 'latin1', start, Math.min(offset, data.length)).trim()]);
    offset += step;
  }
  return result;
};

/** FSPT and VRPT have the same layout up to the last two bytes: usage/mask and usage/topology/mask. */
const readPointers = (data: Buffer, size: 8 | 9): VectorPointer[] =>
  Array.from({ length: Math.floor(data.length / size) }, (_, index) => {
    const offset = index * size;
    return {
      name: `${data[offset]}:${data.readUInt32LE(offset + 1)}`,
      orientation: data[offset + 5]!,
      usage: data[offset + 6]!,
      topology: size === 9 ? data[offset + 7]! : 0,
    };
  });

const readCoordinates = (record: Iso8211Record): VectorRecord['coordinates'] =>
  record.fields.flatMap(({ tag, data }) => {
    if (tag !== 'SG2D' && tag !== 'SG3D') return [];
    const size = tag === 'SG3D' ? 12 : 8;
    return Array.from({ length: Math.floor(data.length / size) }, (_, index): [number, number, number?] => {
      const offset = index * size;
      const position: [number, number, number?] = [data.readInt32LE(offset), data.readInt32LE(offset + 4)];
      if (size === 12) position.push(data.readInt32LE(offset + 8));
      return position;
    });
  });

/** Applies an update's control field (FSPC, VRPC, SGCC): instruction, 1-based index and count. */
const applyControl = <T>(target: T[], control: Buffer | undefined, values: T[]): void => {
  if (!control) return;
  const instruction = control[0]!;
  const index = Math.max(0, control.readUInt16LE(1) - 1);
  const count = control.readUInt16LE(3);
  if (instruction === INSERT) target.splice(index, 0, ...values);
  else if (instruction === DELETE) target.splice(index, count);
  else target.splice(index, count, ...values);
};

/** Compilation scale of a base cell, from its first records only. */
export const readCompilationScale = (file: Buffer): number => {
  for (const record of readIso8211(file)) {
    const dspm = field(record, 'DSPM');
    if (dspm) return dspm.readUInt32LE(8);
  }
  return 0;
};

/**
 * An open (unencrypted) S-57 cell in memory: the base file, then its updates in order.
 * Covers the chain-node topology that ENC and Inland ENC use.
 */
export class S57Cell {
  readonly info: EncCellInfo = {};
  /** Data set name, usually the file name (US5LGBCF.000). */
  name = '';
  private coordinateFactor = 1e7;
  private soundingFactor = 10;
  private wideNationalText = false;
  private readonly vectors = new Map<string, VectorRecord>();
  private readonly features = new Map<number, FeatureRecord>();

  constructor(base: Buffer, updates: Buffer[] = []) {
    this.apply(base, true);
    if (this.features.size === 0) throw new Error('Unsupported file: no S-57 chart objects were found in it');
    for (const update of updates) this.apply(update, false);
  }

  private apply(file: Buffer, isBase: boolean): void {
    for (const record of readIso8211(file)) {
      const dsid = field(record, 'DSID');
      if (dsid) this.readIdentification(dsid, field(record, 'DSSI'), isBase);
      const dspm = field(record, 'DSPM');
      if (dspm && isBase) {
        const scale = dspm.readUInt32LE(8);
        if (scale > 0) this.info.compilationScale = scale;
        this.coordinateFactor = dspm.readUInt32LE(16) || 1e7;
        this.soundingFactor = dspm.readUInt32LE(20) || 10;
      }
      const vrid = field(record, 'VRID');
      if (vrid) this.applyVector(record, vrid);
      const frid = field(record, 'FRID');
      if (frid) this.applyFeature(record, frid);
    }
  }

  private readIdentification(dsid: Buffer, dssi: Buffer | undefined, isBase: boolean): void {
    const text = dsid.toString('latin1', 7);
    const [name, edition, update, ...rest] = text.split('\x1f');
    if (isBase) this.name = name?.trim() ?? '';
    if (isBase && Number.isInteger(Number.parseInt(edition ?? '', 10))) this.info.edition = Number.parseInt(edition!, 10);
    if (Number.isInteger(Number.parseInt(update ?? '', 10))) this.info.update = Number.parseInt(update!, 10);
    // UADT and ISDT are fixed at 8 characters each, so they carry no terminator.
    const dates = (rest[0] ?? '').match(/^(\d{8})(\d{8})/);
    if (dates) {
      this.info.updateDate = dates[1]!;
      this.info.issueDate = dates[2]!;
    }
    if (isBase && dssi) this.wideNationalText = dssi[2] === 2;
  }

  private applyVector(record: Iso8211Record, vrid: Buffer): void {
    const name = `${vrid[0]}:${vrid.readUInt32LE(1)}`;
    const instruction = vrid[7]!;
    const coordinates = readCoordinates(record);
    const pointers = record.fields.filter(({ tag }) => tag === 'VRPT').flatMap(({ data }) => readPointers(data, 9));
    if (instruction === DELETE) {
      this.vectors.delete(name);
      return;
    }
    const current = this.vectors.get(name);
    if (instruction === INSERT || !current) {
      this.vectors.set(name, { coordinates, pointers });
      return;
    }
    applyControl(current.coordinates, field(record, 'SGCC'), coordinates);
    applyControl(current.pointers, field(record, 'VRPC'), pointers);
  }

  private applyFeature(record: Iso8211Record, frid: Buffer): void {
    const id = frid.readUInt32LE(1);
    const instruction = frid[11]!;
    if (instruction === DELETE) {
      this.features.delete(id);
      return;
    }
    const attributes = record.fields.flatMap(({ tag, data }) =>
      tag === 'ATTF' ? readAttributes(data, false)
        : tag === 'NATF' ? readAttributes(data, this.wideNationalText)
          : []);
    const pointers = record.fields.filter(({ tag }) => tag === 'FSPT').flatMap(({ data }) => readPointers(data, 8));
    const current = this.features.get(id);
    if (instruction === INSERT || !current) {
      this.features.set(id, {
        primitive: frid[5]!,
        objectCode: frid.readUInt16LE(7),
        attributes: new Map(attributes.filter(([, value]) => value !== '' && value !== DELETED_VALUE)),
        pointers,
      });
      return;
    }
    for (const [code, value] of attributes) {
      if (value === DELETED_VALUE || value === '') current.attributes.delete(code);
      else current.attributes.set(code, value);
    }
    applyControl(current.pointers, field(record, 'FSPC'), pointers);
  }

  /** The features of the wanted classes whose geometry is complete. */
  *read(wanted: ReadonlySet<number>): Generator<S57Feature> {
    for (const feature of this.features.values()) {
      if (!wanted.has(feature.objectCode)) continue;
      const geometry = this.geometry(feature);
      if (!geometry) continue;
      const attributes: Record<string, string> = {};
      for (const [code, value] of feature.attributes) {
        const acronym = S57_ATTRIBUTES.get(code);
        if (acronym) attributes[acronym.toLowerCase()] = value;
      }
      yield { objectCode: feature.objectCode, geometry, attributes };
    }
  }

  private geometry(feature: FeatureRecord): S57Geometry | null {
    if (feature.primitive === 1) return this.points(feature);
    const edges = feature.pointers.flatMap((pointer) => {
      const edge = this.edge(pointer);
      return edge ? [edge] : [];
    });
    if (edges.length === 0) return null;
    if (feature.primitive === 2) {
      const lines = joinEdges(edges).map((line) => line.positions);
      return lines.length === 1
        ? { type: 'LineString', coordinates: lines[0]! }
        : { type: 'MultiLineString', coordinates: lines };
    }
    // An area with a missing edge would be drawn wrong, which on a chart is worse than not drawn.
    if (feature.primitive !== 3 || edges.length !== feature.pointers.length) return null;
    const rings = (interior: boolean): number[][][] => joinEdges(edges.filter((edge) => edge.interior === interior))
      .filter((ring) => ring.start === ring.end && ring.positions.length >= 4)
      .map((ring) => ring.positions);
    const outer = rings(false);
    if (outer.length === 0) return null;
    const polygons = outer.map((ring) => [ring]);
    for (const hole of rings(true)) {
      (polygons.find(([ring]) => containsPoint(ring!, hole[0]!)) ?? polygons[0]!).push(hole);
    }
    return polygons.length === 1
      ? { type: 'Polygon', coordinates: polygons[0]! }
      : { type: 'MultiPolygon', coordinates: polygons };
  }

  private points(feature: FeatureRecord): S57Geometry | null {
    const positions = feature.pointers.flatMap(({ name }) => (this.vectors.get(name)?.coordinates ?? []).map((c) => this.position(c)));
    if (positions.length === 0) return null;
    // SOUNDG groups many soundings in one isolated node.
    return positions.length === 1
      ? { type: 'Point', coordinates: positions[0]! }
      : { type: 'MultiPoint', coordinates: positions };
  }

  private edge(pointer: VectorPointer): Edge | null {
    const record = this.vectors.get(pointer.name);
    if (!record || pointer.name.startsWith(`${ISOLATED_NODE}:`)) return null;
    const begin = record.pointers.find(({ topology }) => topology === BEGIN_NODE)?.name;
    const end = record.pointers.find(({ topology }) => topology === END_NODE)?.name;
    const first = begin ? this.vectors.get(begin)?.coordinates[0] : undefined;
    const last = end ? this.vectors.get(end)?.coordinates[0] : undefined;
    if (!begin || !end || !first || !last) return null;
    const positions = [first, ...record.coordinates, last].map((c) => this.position(c));
    const interior = pointer.usage === INTERIOR;
    return pointer.orientation === REVERSE
      ? { start: end, end: begin, positions: positions.reverse(), interior }
      : { start: begin, end, positions, interior };
  }

  private position([y, x, z]: [number, number, number?]): number[] {
    const position = [x / this.coordinateFactor, y / this.coordinateFactor];
    if (z !== undefined) position.push(z / this.soundingFactor);
    return position;
  }
}

interface Edge { start: string; end: string; positions: number[][]; interior: boolean }

/** Joins edges that share a node into lines, or into rings that end where they start. */
const joinEdges = (edges: Edge[]): Edge[] => {
  const pending = [...edges];
  const lines: Edge[] = [];
  while (pending.length > 0) {
    const line = { ...pending.shift()! };
    line.positions = [...line.positions];
    while (line.start !== line.end) {
      // Cells list the edges in order, so the match is nearly always the first one.
      const index = pending.findIndex((edge) => edge.start === line.end || edge.end === line.end);
      if (index < 0) break;
      const [next] = pending.splice(index, 1);
      const forward = next!.start === line.end;
      const positions = forward ? next!.positions : [...next!.positions].reverse();
      for (let i = 1; i < positions.length; i += 1) line.positions.push(positions[i]!);
      line.end = forward ? next!.end : next!.start;
    }
    lines.push(line);
  }
  return lines;
};

const containsPoint = (ring: number[][], point: number[]): boolean => {
  const [x, y] = point as [number, number];
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i] as [number, number];
    const [xj, yj] = ring[j] as [number, number];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
