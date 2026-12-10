import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { ChartJobService } from './chart-job.service.js';
import type { LocalChartSource } from '../types/chart-source.types.js';

const chart: LocalChartSource = { id: 'x', label: 'X', kind: 'vector', storage: 'mbtiles', available: true };

test('ChartJobService runs one chart job at a time and goes on after a failure', async () => {
  const jobs = new ChartJobService();
  const events: string[] = [];
  const task = (name: string, fails = false) => async (): Promise<LocalChartSource> => {
    events.push(`start ${name}`);
    await wait(5);
    events.push(`end ${name}`);
    if (fails) throw new Error('broken');
    return chart;
  };
  const a = jobs.enqueue('s57', 'a', 'A', task('a', true));
  const b = jobs.enqueue('enc-download', 'b', 'B', task('b'));
  await wait(60);
  assert.deepEqual(events, ['start a', 'end a', 'start b', 'end b']);
  assert.equal(jobs.get(a.id)?.error, 'broken');
  assert.equal(jobs.get(b.id)?.status, 'completed');
});

test('ChartJobService cancels downloads, waiting or running, and never an import', async () => {
  const jobs = new ChartJobService();
  let ran = false;
  const running = jobs.enqueue('enc-download', 'a', 'A', ({ signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  }));
  const waiting = jobs.enqueue('enc-download', 'b', 'B', async () => { ran = true; return chart; });
  const imported = jobs.enqueue('s57', 'c', 'C', async () => chart);
  await wait(5);
  assert.equal(jobs.cancel('b'), true);
  assert.equal(jobs.cancel('c'), false);
  assert.equal(jobs.cancel('a'), true);
  await wait(5);
  assert.deepEqual([running, waiting, imported].map(({ id }) => jobs.get(id)?.status), ['failed', 'failed', 'completed']);
  assert.equal(jobs.get(running.id)?.error, 'Download cancelled');
  assert.equal(ran, false);
  assert.equal(jobs.active('a'), null);
});
