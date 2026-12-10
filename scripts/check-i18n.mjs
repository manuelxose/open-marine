// Every text the UI translates must exist in both languages.
//   node scripts/check-i18n.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = fileURLToPath(new URL('../marine-instrumentation-ui/src/app/', import.meta.url));
const TEXT = /'((?:[^'\\\n]|\\.)*)'/.source;
const QUOTED = TEXT.replace('((', '(?:(');
const USES = [
  new RegExp(`${TEXT}\\s*\\|\\s*translate`, 'g'), // 'x' | translate
  new RegExp(`\\btranslate\\(\\s*${TEXT}`, 'g'), // translate('x')
  new RegExp(`\\b(?:label|title|description|hint|reason|message|note): ${TEXT}`, 'g'), // label: 'x'
];
const CHOICE = new RegExp(`\\?\\s*(${QUOTED}\\s*:\\s*${QUOTED})\\s*(?:\\)\\s*\\|\\s*translate|,\\s*\\{)`, 'g'); // (a ? 'x' : 'y') | translate

/** Texts in `source` that reach the translator. */
export function usedTexts(source) {
  const found = USES.flatMap((use) => [...source.matchAll(use)].map((match) => match[1]));
  for (const [, pair] of source.matchAll(CHOICE)) {
    found.push(...[...pair.matchAll(new RegExp(TEXT, 'g'))].map((match) => match[1]));
  }
  return new Set(found.map((text) => text.replace(/\\(.)/g, '$1')));
}

function loadDictionary(source) {
  const start = source.search(/export const \w+/);
  const body = source.slice(start, source.lastIndexOf('};') + 1).replace(/^export const \w+(?:: [^=]+)? = /, 'return ');
  return new Function(body)();
}

const keys = (tree, prefix = '') =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'object' ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`]);

/** Acronyms, units, ids, suffixes of built keys and names such as OpenSeaMap read the same in both languages. */
const isCode = (text) =>
  !/[a-z]{3}/.test(text) || /^_|^\w*[a-z][A-Z]\w*( \([A-Z]+\))?$|^MBTiles$/.test(text) || /^[a-z0-9]+([-_./][a-z0-9]+)+$/i.test(text);

function main() {
  const read = (path) => readFileSync(join(APP, path), 'utf8').replaceAll('\r\n', '\n');
  const en = new Set(keys(loadDictionary(read('core/i18n/en.ts'))));
  const es = new Set(keys(loadDictionary(read('core/i18n/es.ts'))));
  const phrases = new Set(Object.keys(loadDictionary(read('core/i18n/es-phrases.ts'))));
  const problems = [
    ...[...en].filter((key) => !es.has(key)).map((key) => `es.ts lacks ${key}`),
    ...[...es].filter((key) => !en.has(key)).map((key) => `en.ts lacks ${key}`),
  ];
  // The autopilot manual holds its own Spanish and English versions.
  for (const file of readdirSync(APP, { recursive: true })) {
    if (!/\.(ts|html)$/.test(file) || /\.spec\.ts$|i18n[\\/]|autopilot-manual\.content/.test(file)) continue;
    for (const text of usedTexts(read(file))) {
      if (phrases.has(text) || en.has(text)) continue;
      if (/^[a-z_]+(\.[a-z0-9_]+)+$/.test(text)) problems.push(`${file}: unknown key ${text}`);
      else if (!isCode(text)) problems.push(`${file}: no Spanish for "${text}"`);
    }
  }
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`\n${problems.length} texts are missing in one language. Add them to core/i18n.`);
    process.exit(1);
  }
  console.log(`i18n: ${en.size} keys and ${phrases.size} phrases, both languages complete.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
