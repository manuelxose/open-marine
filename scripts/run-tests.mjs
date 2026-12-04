#!/usr/bin/env node
/**
 * OMI — root test harness.
 *
 * `npm test` must mean "run every workspace that has real tests and report an honest exit code".
 * Workspace `npm test` scripts are not usable as-is: marine-instrumentation-ui's `test` is
 * `ng test` (watch mode, never exits) and workspaces without tests (marine-tile-server) used to
 * abort the whole run with "Missing script".
 *
 * Each workspace declares, in its own package.json:
 *   - `test:headless` (preferred) or `test:ci` when it has real tests;
 *   - `test:no-tests` plus a `test:no-tests:reason` when it has no test suite.
 *
 * A workspace can move between those two states by editing only its own package.json; this harness
 * needs no change. A workspace that declares neither fails the run instead of being skipped.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const TEST_SCRIPT = 'test:headless';
const NO_TESTS_SCRIPT = 'test:no-tests';
const isWindows = process.platform === 'win32';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const rootPackage = readJson(join(root, 'package.json'));
const workspaces = rootPackage.workspaces ?? [];

const run = (script, workspace) => {
  const started = Date.now();
  const result = spawnSync('npm', ['run', script, '-w', workspace], {
    cwd: root,
    stdio: 'inherit',
    shell: isWindows,
  });
  return {
    workspace,
    script,
    code: result.status === null ? 1 : result.status,
    seconds: ((Date.now() - started) / 1000).toFixed(1),
  };
};

const plan = [];
const problems = [];

for (const workspace of workspaces) {
  const file = join(root, workspace, 'package.json');
  let pkg;
  try {
    pkg = readJson(file);
  } catch (error) {
    problems.push(`${workspace}: cannot read package.json (${error.message})`);
    continue;
  }
  const scripts = pkg.scripts ?? {};
  if (scripts[TEST_SCRIPT] || scripts['test:ci']) {
    plan.push({ workspace, script: scripts[TEST_SCRIPT] ? TEST_SCRIPT : 'test:ci' });
  } else if (scripts[NO_TESTS_SCRIPT]) {
    plan.push({ workspace, script: NO_TESTS_SCRIPT });
  } else {
    problems.push(
      `${workspace}: no "${TEST_SCRIPT}" and no "${NO_TESTS_SCRIPT}" script; declare one so the harness can decide whether it has tests`,
    );
  }
}

console.log(`[OMI] Test plan (${plan.length} workspace(s)):`);
for (const entry of plan) console.log(`  - ${entry.workspace.padEnd(32)} ${entry.script}`);

const results = [];
for (const entry of plan) {
  console.log(`\n[OMI] === ${entry.workspace} -> npm run ${entry.script} ===`);
  results.push(run(entry.script, entry.workspace));
}

const failed = results.filter((result) => result.code !== 0);
const skipped = results.filter((result) => result.script === NO_TESTS_SCRIPT);

console.log('\n[OMI] Test summary');
for (const result of results) {
  const verdict = result.code === 0 ? (result.script === NO_TESTS_SCRIPT ? 'NO-TESTS' : 'PASS') : 'FAIL';
  console.log(`  ${verdict.padEnd(9)} ${result.workspace.padEnd(32)} exit=${result.code} ${result.seconds}s`);
}
for (const problem of problems) console.log(`  CONFIG    ${problem}`);

if (problems.length > 0) {
  console.error(`\n[OMI] FAIL: ${problems.length} workspace(s) without a declared test policy.`);
  process.exit(1);
}
if (failed.length > 0) {
  console.error(`\n[OMI] FAIL: ${failed.length} workspace(s) failed: ${failed.map((r) => r.workspace).join(', ')}`);
  process.exit(1);
}
if (skipped.length > 0) {
  console.log(`\n[OMI] PASS: every workspace with tests passed; ${skipped.length} workspace(s) declare no tests.`);
} else {
  console.log('\n[OMI] PASS: every workspace passed.');
}
process.exit(0);
