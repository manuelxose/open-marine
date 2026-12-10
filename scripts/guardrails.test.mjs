import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, countColorLiterals } from './check-color-literals.mjs';
import { missingCommands } from './check-docs-commands.mjs';
import { usedTexts } from './check-i18n.mjs';

test('colour literals: hex and numeric rgb/hsl count, tokens and interpolation do not', () => {
  assert.equal(countColorLiterals('color: #fff; background: #1a2b3c80; border: rgba(0, 0, 0, .4);'), 3);
  assert.equal(countColorLiterals('fill: hsl(210 40% 50%); x: rgb(var(--gb-rgb) / .5);'), 1);
  assert.equal(countColorLiterals('color: var(--gb-text); a: #{$name}; b: &#123; c: #section-1;'), 0);
});

test('colour ratchet: reports raised and lowered files', () => {
  const { raised, lowered } = compare({ a: 2, b: 1 }, { a: 3, c: 1 });
  assert.deepEqual(raised, ['a: 2 -> 3', 'c: 0 -> 1']);
  assert.deepEqual(lowered, ['b: 1 -> 0']);
});

test('docs commands: flags missing scripts, workspaces and files', () => {
  const scripts = { '.': { test: '', build: '' }, ui: { 'test:headless': '' } };
  const markdown = [
    '`npm test` `npm run build` `npm run gone`',
    '`npm run test:headless -w ui` `npm run lint -w ui` `npm run x -w nope`',
    '`node scripts/here.mjs` `node scripts/missing.mjs`',
  ].join('\n');
  assert.deepEqual(
    missingCommands(markdown, (name) => scripts[name], (file) => file === 'scripts/here.mjs'),
    ['npm run gone', 'npm run lint -w ui', 'npm run x: unknown workspace nope', 'node scripts/missing.mjs'],
  );
});

test('i18n: finds the texts that reach the translator', () => {
  const source = `{{ 'Depth' | translate }} {{ (on ? 'Stop' : 'Start') | translate }} {{ name }}`
    + ` this.language.translate('{n} more', { n }); const tab = { id: 'general', label: 'General' };`;
  assert.deepEqual([...usedTexts(source)].sort(), ['Depth', 'General', 'Start', 'Stop', '{n} more']);
});
