#!/usr/bin/env node
// Fails when README.md or docs/*.md document a command that does not exist: an `npm run <script>`
// (root, or `-w <workspace>`) missing from that package.json, or a `node scripts/<file>` that is gone.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

const NPM = /\bnpm (?:run ([\w:.-]+)|(test|start))(?:\s+(?:-w|--workspace)[ =]([\w@/.-]+))?/g;
const NODE = /\bnode (scripts\/[\w./-]+\.m?js)\b/g;

/** @returns {string[]} one message per command the docs mention that does not exist */
export function missingCommands(markdown, scriptsFor, fileExists) {
  const missing = [];
  for (const [, run, builtin, workspace] of markdown.matchAll(NPM)) {
    const name = run ?? builtin;
    const scripts = scriptsFor(workspace ?? '.');
    if (!scripts) missing.push(`npm ${run ? 'run ' : ''}${name}: unknown workspace ${workspace}`);
    else if (!(name in scripts)) missing.push(`npm ${run ? 'run ' : ''}${name}${workspace ? ` -w ${workspace}` : ''}`);
  }
  for (const [, file] of markdown.matchAll(NODE)) if (!fileExists(file)) missing.push(`node ${file}`);
  return missing;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const rootPackage = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const byName = new Map([['.', rootPackage.scripts ?? {}]]);
  for (const workspace of rootPackage.workspaces ?? []) {
    const pkg = JSON.parse(readFileSync(join(root, workspace, 'package.json'), 'utf8'));
    byName.set(workspace, pkg.scripts ?? {});
    byName.set(pkg.name, pkg.scripts ?? {});
  }
  const docs = ['README.md', ...readdirSync(join(root, 'docs')).filter((n) => n.endsWith('.md')).map((n) => `docs/${n}`)];
  let failures = 0;
  for (const doc of docs) {
    const problems = missingCommands(
      readFileSync(join(root, doc), 'utf8'),
      (name) => byName.get(name),
      (file) => existsSync(join(root, file)),
    );
    for (const problem of problems) console.error(`  ${doc}: ${problem}`);
    failures += problems.length;
  }
  if (failures > 0) {
    console.error(`[docs] FAIL: ${failures} documented command(s) do not exist.`);
    process.exit(1);
  }
  console.log(`[docs] PASS: every command documented in ${docs.length} file(s) exists.`);
}
