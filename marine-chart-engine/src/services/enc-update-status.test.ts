import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RemoteChartEntry } from '../types/catalog.types.js';
import { compareEncUpdates } from './enc-update-status.js';

const remote = (cellName: string, encEdition?: number, encUpdate?: number): RemoteChartEntry => ({
  id: `noaa-${cellName.toLowerCase()}`, providerId: 'noaa-enc', label: cellName, bounds: [0, 0, 1, 1], format: 's57',
  cellName, ...(encEdition !== undefined ? { encEdition } : {}), ...(encUpdate !== undefined ? { encUpdate } : {}),
});
const local = (chartId: string, sourceCell: string, edition?: number, update?: number) => ({
  chartId, sourceCell, cell: { ...(edition !== undefined ? { edition } : {}), ...(update !== undefined ? { update } : {}) },
});

test('compareEncUpdates tells current, updated and new-edition cells apart', () => {
  const catalog = [remote('US5AAA01', 5, 3), remote('US5BBB01', 6, 0), remote('US5CCC01', 2, 1)];
  const states = compareEncUpdates(
    [local('a', 'US5AAA01.000', 5, 1), local('b', 'us5bbb01.000', 5, 4), local('c', 'US5CCC01.000', 2, 1), local('d', 'ES5VIGO1.000', 1, 0)],
    catalog,
  ).map((s) => [s.chartId, s.state]);
  assert.deepEqual(states, [['a', 'update-available'], ['b', 'new-edition'], ['c', 'current'], ['d', 'not-in-catalog']]);
});

test('compareEncUpdates says unknown when the catalogue or the import lacks an edition', () => {
  assert.equal(compareEncUpdates([local('a', 'US5AAA01.000', 5, 0)], [remote('US5AAA01')])[0]?.state, 'unknown');
  assert.equal(compareEncUpdates([local('a', 'US5AAA01.000')], [remote('US5AAA01', 5, 0)])[0]?.state, 'unknown');
});
