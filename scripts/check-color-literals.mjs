#!/usr/bin/env node
// Colour-literal ratchet for the UI: colours come from the `--gb-*` tokens. Existing literals are
// frozen per file in color-literals-baseline.json; a file may only lose literals, never gain them.
//   node scripts/check-color-literals.mjs           check (fails on any difference from the baseline)
//   node scripts/check-color-literals.mjs --update  lower the baseline after removing literals
// --update never raises a count or admits a new file: that needs a reviewed hand edit of the JSON.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const UI_SRC = join(root, 'marine-instrumentation-ui', 'src');
const BASELINE = join(root, 'scripts', 'color-literals-baseline.json');
// The token sources themselves. _tokens.scss is the legacy layer M4a folds into --gb-*.
const TOKEN_FILES = new Set([
  'marine-instrumentation-ui/src/app/shared/styles/_glass-bridge-theme.scss',
  'marine-instrumentation-ui/src/app/shared/styles/_tokens.scss',
]);

const HEX = /(?<![\w&$])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const FUNC = /\b(?:rgba?|hsla?)\(\s*[\d.]/g;

export function countColorLiterals(text) {
  return (text.match(HEX)?.length ?? 0) + (text.match(FUNC)?.length ?? 0);
}

// shortcut: .html templates are not scanned (template refs like #face look like hex); inline style
// colours in templates are rare today, add an attribute-aware scan if they start to appear.
const scanned = (name) => /\.(scss|css|ts)$/.test(name) && !/\.(spec|test)\.ts$/.test(name);

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return walk(path);
    return entry.isFile() && scanned(entry.name) ? [path] : [];
  });
}

export function currentCounts() {
  const counts = {};
  for (const file of walk(UI_SRC)) {
    const key = relative(root, file).replaceAll('\\', '/');
    if (TOKEN_FILES.has(key)) continue;
    const count = countColorLiterals(readFileSync(file, 'utf8'));
    if (count > 0) counts[key] = count;
  }
  return counts;
}

export function compare(baseline, current) {
  const raised = [];
  const lowered = [];
  for (const file of new Set([...Object.keys(baseline), ...Object.keys(current)])) {
    const before = baseline[file] ?? 0;
    const now = current[file] ?? 0;
    if (now > before) raised.push(`${file}: ${before} -> ${now}`);
    else if (now < before) lowered.push(`${file}: ${before} -> ${now}`);
  }
  return { raised, lowered };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const current = currentCounts();
  const { raised, lowered } = compare(baseline, current);
  if (raised.length > 0) {
    console.error('[colors] FAIL: new colour literals. Use var(--gb-*) tokens instead:');
    for (const line of raised) console.error(`  ${line}`);
    process.exit(1);
  }
  if (process.argv.includes('--update')) {
    const next = Object.fromEntries(Object.entries(current).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`[colors] baseline lowered for ${lowered.length} file(s).`);
    process.exit(0);
  }
  if (lowered.length > 0) {
    console.error('[colors] FAIL: literals were removed; lock that in with --update:');
    for (const line of lowered) console.error(`  ${line}`);
    process.exit(1);
  }
  const total = Object.values(current).reduce((sum, n) => sum + n, 0);
  console.log(`[colors] PASS: ${total} legacy literal(s) in ${Object.keys(current).length} file(s), none new.`);
}
