import fs from 'node:fs';
import path from 'node:path';

/** Synchronous, so two requests cannot mix their read and write of the same file; a power cut leaves the old one. */
export const writeJsonAtomic = (file: string, content: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(content, null, 2)}\n`, 'utf8');
  fs.renameSync(`${file}.tmp`, file);
};
