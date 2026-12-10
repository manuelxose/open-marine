import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { SafeArchiveExtractor, assertSafeEntry } from './safe-archive-extractor.js';

const root = path.resolve('/tmp/extract-root');

test('assertSafeEntry allows normal nested paths', () => {
  assert.doesNotThrow(() => assertSafeEntry('ENC_ROOT/US5EXAMPLE/US5EXAMPLE.000', root));
});

test('assertSafeEntry rejects parent traversal', () => {
  assert.throws(() => assertSafeEntry('../evil.000', root), /path traversal|escapes/i);
});

test('assertSafeEntry rejects absolute paths', () => {
  assert.throws(() => assertSafeEntry('/etc/passwd', root), /absolute path/i);
});

test('assertSafeEntry rejects windows-style drive paths', () => {
  assert.throws(() => assertSafeEntry('C:\\windows\\system32', root), /absolute path/i);
});

/** A ZIP as any tool writes it: local headers with data, central directory and its end record. */
const zip = (files: Array<{ name: string; content: string; stored?: boolean }>): Buffer => {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { name, content, stored } of files) {
    const raw = Buffer.from(content);
    const data = stored ? raw : zlib.deflateRawSync(raw);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(stored ? 0 : 8, 4);
    common.writeUInt32LE(zlib.crc32(raw), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(raw.length, 18);
    common.writeUInt16LE(Buffer.byteLength(name), 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, tail, Buffer.from(name));
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), common, Buffer.from(name), data]);
    locals.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
};

const extract = async (archive: Buffer): Promise<string> => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omi-zip-'));
  fs.writeFileSync(path.join(directory, 'a.zip'), archive);
  await new SafeArchiveExtractor().extractZip(path.join(directory, 'a.zip'), path.join(directory, 'out'));
  return path.join(directory, 'out');
};

test('extractZip reads compressed and stored files in folders', async () => {
  const out = await extract(zip([
    { name: 'ENC_ROOT/A/A.000', content: 'chart '.repeat(500) },
    { name: 'README.TXT', content: 'plain', stored: true },
  ]));
  assert.equal(fs.readFileSync(path.join(out, 'ENC_ROOT', 'A', 'A.000'), 'utf8'), 'chart '.repeat(500));
  assert.equal(fs.readFileSync(path.join(out, 'README.TXT'), 'utf8'), 'plain');
});

test('extractZip refuses files outside its folder and broken archives', async () => {
  await assert.rejects(extract(zip([{ name: '../evil.000', content: 'x' }])), /traversal|escapes/i);
  await assert.rejects(extract(zip([{ name: 'a.000', content: 'x' }]).subarray(0, 40)));
});
