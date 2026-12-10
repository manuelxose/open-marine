import crypto from 'node:crypto';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';

const MAX_ATTEMPTS = 4;
const STALL_MS = 60_000;

export interface FileDownload {
  url: string;
  target: string;
  /** Bytes that must stay free on the disk. */
  reserveBytes: number;
  expectedSha256?: string;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number | undefined) => void;
  retryDelayMs?: number;
}

class PermanentDownloadError extends Error {}

/**
 * Downloads to disk without holding the file in memory. A cut connection is retried from where it
 * stopped, also by a later job, as long as the server still has the same version of the file.
 */
export const downloadFile = async (request: FileDownload): Promise<void> => {
  await fsPromises.mkdir(path.dirname(request.target), { recursive: true });
  for (let attempt = 1; ; attempt += 1) {
    try {
      await transfer(request);
      break;
    } catch (error) {
      if (request.signal?.aborted) {
        await discard(request.target);
        throw error;
      }
      if (error instanceof PermanentDownloadError || attempt === MAX_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * (request.retryDelayMs ?? 2_000)));
    }
  }
  if (request.expectedSha256) await verify(`${request.target}.part`, request.expectedSha256, request.target);
  await fsPromises.rename(`${request.target}.part`, request.target);
  await fsPromises.rm(`${request.target}.part.json`, { force: true });
};

const transfer = async ({ url, target, reserveBytes, signal, onProgress }: FileDownload): Promise<void> => {
  const part = `${target}.part`;
  const validator = await resumeValidator(target, url);
  const offset = validator ? (await fsPromises.stat(part).catch(() => null))?.size ?? 0 : 0;

  const stall = new AbortController();
  let timer = setTimeout(() => stall.abort(new Error('The download stopped responding')), STALL_MS);
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'OpenMarine-ChartEngine/0.1.0',
        ...(offset > 0 ? { Range: `bytes=${offset}-`, 'If-Range': validator! } : {}),
      },
      signal: signal ? AbortSignal.any([signal, stall.signal]) : stall.signal,
    });
    if (response.status === 416) {
      await discard(target);
      throw new Error('The partial download did not match the file');
    }
    if (!response.ok || !response.body) {
      const message = `Chart provider returned ${response.status} for ${url}`;
      throw response.status >= 500 || response.status === 429 ? new Error(message) : new PermanentDownloadError(message);
    }

    const resumed = response.status === 206;
    let done = resumed ? offset : 0;
    const length = Number(response.headers.get('content-length'));
    // With a content encoding the length is that of the compressed bytes, not of what is written.
    const total = length > 0 && !response.headers.get('content-encoding') ? done + length : undefined;
    const { bavail, bsize } = await fsPromises.statfs(path.dirname(target));
    if ((total ?? 0) - done + reserveBytes > bavail * bsize) {
      throw new PermanentDownloadError('There is not enough free disk space for this chart');
    }
    if (!resumed) {
      // A weak ETag cannot be used to resume.
      const etag = response.headers.get('etag');
      const next = etag && !etag.startsWith('W/') ? etag : response.headers.get('last-modified');
      await fsPromises.writeFile(`${part}.json`, JSON.stringify({ url, validator: next }), 'utf8');
    }

    const file = await fsPromises.open(part, resumed ? 'a' : 'w');
    try {
      for await (const chunk of response.body) {
        clearTimeout(timer);
        timer = setTimeout(() => stall.abort(new Error('The download stopped responding')), STALL_MS);
        await file.writeFile(chunk);
        done += chunk.length;
        onProgress?.(done, total);
      }
    } finally {
      await file.close();
    }
    if (total !== undefined && done !== total) throw new Error(`The download was cut at ${done} of ${total} bytes`);
  } finally {
    clearTimeout(timer);
  }
};

const resumeValidator = async (target: string, url: string): Promise<string | null> => {
  try {
    const saved = JSON.parse(await fsPromises.readFile(`${target}.part.json`, 'utf8')) as { url: string; validator: string | null };
    return saved.url === url ? saved.validator : null;
  } catch {
    return null;
  }
};

const discard = async (target: string): Promise<void> => {
  await fsPromises.rm(`${target}.part`, { force: true });
  await fsPromises.rm(`${target}.part.json`, { force: true });
};

const verify = async (file: string, expected: string, target: string): Promise<void> => {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  if (hash.digest('hex') !== expected.toLowerCase()) {
    await discard(target);
    throw new Error('The downloaded chart does not match its checksum');
  }
};
