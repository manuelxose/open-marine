import { noaaCellsVm } from './noaa-enc-cells.component';
import type { ChartCatalogEntry } from '../../../../data-access/chart/chart-remote-catalog.service';

const entry = (cellName: string, scale: number, status?: ChartCatalogEntry['status']): ChartCatalogEntry => ({
  id: `noaa-${cellName.toLowerCase()}`,
  providerId: 'noaa-enc',
  label: cellName,
  bounds: [-118.2, 33.6, -117.9, 33.9],
  format: 's57',
  scale,
  cellName,
  ...(status ? { status } : {}),
});

describe('noaaCellsVm', () => {
  it('lists the most detailed cells first and joins installed cells by name, keeping their chart id', () => {
    const vm = noaaCellsVm(
      [entry('US4CA1FU', 45000), entry('US5LGBCF', 12000), entry('US3CA52M', 250000, 'installed')],
      [{ chartId: 'us5lgbcf', cellName: 'US5LGBCF', state: 'update-available' }],
    );
    expect(vm.map((cell) => [cell.entry.cellName, cell.state, cell.installedAs])).toEqual([
      ['US5LGBCF', 'update-available', 'us5lgbcf'],
      ['US4CA1FU', 'not-installed', null],
      ['US3CA52M', 'installed', 'noaa-us3ca52m'],
    ]);
  });
});
