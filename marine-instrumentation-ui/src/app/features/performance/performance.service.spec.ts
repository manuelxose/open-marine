import { TestBed } from '@angular/core/testing';
import { PATHS } from '@omi/marine-data-contract';
import { firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import { PerformanceService } from './performance.service';
import { parsePolarCSV } from './utils/polar-parser';

const KN = 1 / 1.9438444924406; // m/s
const DEG = Math.PI / 180;

describe('PerformanceService', () => {
  beforeEach(() => localStorage.clear());

  const perform = (sowKn: number, twaDeg: number, twsKn: number) => {
    const values: Record<string, number> = {
      [PATHS.navigation.speedThroughWater]: sowKn * KN,
      [PATHS.environment.wind.angleTrueWater]: twaDeg * DEG,
      [PATHS.environment.wind.speedTrue]: twsKn * KN,
    };
    TestBed.configureTestingModule({
      providers: [{ provide: DatapointStoreService, useValue: { observe: (path: string) => of({ value: values[path] }) } }],
    });
    const service = TestBed.inject(PerformanceService);
    service.setPolar(parsePolarCSV('twa,6,12\n45,3,6\n90,5,8\n135,4,7\n'));
    return firstValueFrom(service.performance$);
  };

  it('compares Signal K speeds and angles with the polar in knots and degrees', async () => {
    const perf = await perform(6, -90, 12);
    expect(perf.polarTarget).toBeCloseTo(8, 3);
    expect(perf.polarRatio).toBeCloseTo(75, 1);
    expect(perf.currentVmg).toBeCloseTo(0, 3);
  });

  it('reports the best VMG of each side from its own angle', async () => {
    const perf = await perform(6, 60, 12);
    expect(perf.vmgUpwind).toBeCloseTo(6 * Math.SQRT1_2, 3);
    expect(perf.vmgDownwind).toBeCloseTo(7 * Math.SQRT1_2, 3);
    expect(perf.recommendation).toBe('Head up 15°');
  });
});
