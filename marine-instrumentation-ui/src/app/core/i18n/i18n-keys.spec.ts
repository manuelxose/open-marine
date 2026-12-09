import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { en } from './en';
import { es } from './es';

// Both runners (ng test, vitest) start in the UI workspace root.
const APP_DIR = join(process.cwd(), 'src', 'app');
// Diagnostics signal ids that happen to start with a dictionary root; they are not translation keys.
const NOT_KEYS = new Set(['nav.sog', 'nav.cog', 'nav.heading', 'nav.position']);

function leafKeys(node: unknown, prefix = ''): string[] {
  if (typeof node !== 'object' || node === null) return [prefix];
  return Object.entries(node).flatMap(([k, v]) => leafKeys(v, prefix ? `${prefix}.${k}` : k));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'i18n' ? [] : sourceFiles(path);
    return /\.(ts|html)$/.test(name) && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('i18n dictionaries', () => {
  const enKeys = new Set(leafKeys(en));
  const esKeys = new Set(leafKeys(es));

  it('en and es have the same keys', () => {
    expect([...enKeys].filter((k) => !esKeys.has(k))).toEqual([]);
    expect([...esKeys].filter((k) => !enKeys.has(k))).toEqual([]);
  });

  it('every key literal used in the app exists in both languages', () => {
    const roots = new Set(Object.keys(en));
    const missing: string[] = [];
    for (const file of sourceFiles(APP_DIR)) {
      const src = readFileSync(file, 'utf8');
      // Dotted literals whose first segment is a dictionary root, e.g. 'settings.widgets.title'.
      // Templates quote bindings with " (expressions), so only their '-quoted strings are literals.
      const literal = file.endsWith('.html')
        ? /'([a-z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+){1,5})'/g
        : /['"`]([a-z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+){1,5})['"`]/g;
      for (const [, key = ''] of src.matchAll(literal)) {
        if (NOT_KEYS.has(key)) continue;
        if (roots.has(key.split('.')[0] ?? '') &&!(enKeys.has(key) && esKeys.has(key))) {
          missing.push(`${key} (${relative(APP_DIR, file)})`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
