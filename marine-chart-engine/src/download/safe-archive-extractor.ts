import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';

export interface SafeExtractOptions {
  /** Maximum number of entries allowed in the archive. */
  maxEntries?: number;
  /** Maximum total uncompressed size allowed, in bytes. */
  maxTotalBytes?: number;
}

const DEFAULT_MAX_ENTRIES = 10_000;
const DEFAULT_MAX_TOTAL_BYTES = 4 * 1024 * 1024 * 1024; // 4 GB

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;

interface ZipEntry {
  name: string;
  method: number;
  encrypted: boolean;
  compressedSize: number;
  size: number;
  headerOffset: number;
}

/**
 * Extracts a ZIP archive after validating it against zip-slip path traversal and
 * resource-exhaustion (entry count / total uncompressed size). The whole directory
 * is checked before any file is written to disk.
 */
export class SafeArchiveExtractor {
  async extractZip(zipPath: string, extractDir: string, options: SafeExtractOptions = {}): Promise<void> {
    const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    const maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
    const file = await fsPromises.open(zipPath, 'r');
    try {
      const entries = await readDirectory(file);
      if (entries.length > maxEntries) {
        throw new Error(`Archive rejected: ${entries.length} entries exceeds limit of ${maxEntries}`);
      }
      const resolvedRoot = path.resolve(extractDir);
      for (const entry of entries) assertSafeEntry(entry.name, resolvedRoot);
      const totalBytes = entries.reduce((total, entry) => total + entry.size, 0);
      if (totalBytes > maxTotalBytes) {
        throw new Error(
          `Archive rejected: uncompressed size ${totalBytes} bytes exceeds limit of ${maxTotalBytes} bytes`,
        );
      }
      for (const entry of entries) await this.extractEntry(file, zipPath, entry, resolvedRoot);
    } finally {
      await file.close();
    }
  }

  private async extractEntry(file: fsPromises.FileHandle, zipPath: string, entry: ZipEntry, root: string): Promise<void> {
    const name = entry.name.replace(/\\/g, '/');
    const target = path.resolve(root, name);
    if (name.endsWith('/')) {
      await fsPromises.mkdir(target, { recursive: true });
      return;
    }
    if (entry.encrypted || (entry.method !== STORED && entry.method !== DEFLATED)) {
      throw new Error(`Unsupported archive entry: ${entry.name}`);
    }
    await fsPromises.mkdir(path.dirname(target), { recursive: true });
    const header = await readAt(file, entry.headerOffset, 30);
    if (header.readUInt32LE(0) !== LOCAL_HEADER) throw new Error('Damaged ZIP archive');
    const start = entry.headerOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    if (entry.compressedSize === 0) {
      await fsPromises.writeFile(target, '');
      return;
    }
    let written = 0;
    // The directory is written by whoever made the archive: never trust its size while inflating.
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        written += chunk.length;
        done(written > entry.size ? new Error(`Archive rejected: ${entry.name} is larger than declared`) : null, chunk);
      },
    });
    const source = fs.createReadStream(zipPath, { start, end: start + entry.compressedSize - 1 });
    const output = fs.createWriteStream(target);
    if (entry.method === DEFLATED) await pipeline(source, zlib.createInflateRaw(), limit, output);
    else await pipeline(source, limit, output);
    if (written !== entry.size) throw new Error(`Damaged ZIP archive: ${entry.name} is incomplete`);
  }
}

const readAt = async (file: fsPromises.FileHandle, position: number, length: number): Promise<Buffer> => {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  if (bytesRead !== length) throw new Error('Damaged ZIP archive');
  return buffer;
};

/** The central directory. ZIP64 is not read: no chart provider in the catalogue publishes archives over 4 GB. */
const readDirectory = async (file: fsPromises.FileHandle): Promise<ZipEntry[]> => {
  const { size } = await file.stat();
  const tail = await readAt(file, Math.max(0, size - 65_557), Math.min(size, 65_557));
  let end = tail.length - 22;
  while (end >= 0 && tail.readUInt32LE(end) !== END_OF_DIRECTORY) end -= 1;
  if (end < 0) throw new Error('Unsupported file: it is not a ZIP archive');
  const directorySize = tail.readUInt32LE(end + 12);
  const directoryOffset = tail.readUInt32LE(end + 16);
  if (directoryOffset === 0xffffffff || directoryOffset + directorySize > size) throw new Error('Damaged ZIP archive');
  const directory = await readAt(file, directoryOffset, directorySize);
  const entries: ZipEntry[] = [];
  for (let offset = 0; offset + 46 <= directory.length && directory.readUInt32LE(offset) === DIRECTORY_ENTRY;) {
    const flags = directory.readUInt16LE(offset + 8);
    const nameLength = directory.readUInt16LE(offset + 28);
    entries.push({
      name: directory.toString(flags & 0x800 ? 'utf8' : 'latin1', offset + 46, offset + 46 + nameLength),
      method: directory.readUInt16LE(offset + 10),
      encrypted: (flags & 1) === 1,
      compressedSize: directory.readUInt32LE(offset + 20),
      size: directory.readUInt32LE(offset + 24),
      headerOffset: directory.readUInt32LE(offset + 42),
    });
    offset += 46 + nameLength + directory.readUInt16LE(offset + 30) + directory.readUInt16LE(offset + 32);
  }
  return entries;
};

/**
 * Reject absolute paths, parent-directory traversal, and any entry that resolves
 * outside the extraction root.
 */
export function assertSafeEntry(entryName: string, resolvedRoot: string): void {
  const normalized = entryName.replace(/\\/g, '/');

  if (path.isAbsolute(normalized) || /^[a-zA-Z]:[\\/]/.test(normalized)) {
    throw new Error(`Unsafe archive entry (absolute path): ${entryName}`);
  }

  const segments = normalized.split('/');
  if (segments.includes('..')) {
    throw new Error(`Unsafe archive entry (path traversal): ${entryName}`);
  }

  const target = path.resolve(resolvedRoot, normalized);
  const rootWithSep = resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep;
  if (target !== resolvedRoot && !target.startsWith(rootWithSep)) {
    throw new Error(`Unsafe archive entry (escapes extraction directory): ${entryName}`);
  }
}
