import { describe, expect, it } from 'vitest';
import { interpolatePolar, parsePolarCSV } from './polar-parser';

describe('parsePolarCSV', () => {
  it('reads a CSV table', () => {
    const polar = parsePolarCSV('twa,6,12\n45,3,5\n90,4.5,6.5\n', 'Test');
    expect(polar.twsValues).toEqual([6, 12]);
    expect(polar.twaValues).toEqual([45, 90]);
    expect(polar.data).toEqual([[3, 4.5], [5, 6.5]]);
    expect(interpolatePolar(polar, 9, 90)).toBe(5.5);
  });

  it('reads a tab or space separated .pol table', () => {
    const polar = parsePolarCSV('TWA\\TWS\t6\t12\n0\t0\t0\n52  3.9  5.6\n90 4.8 6.9\n');
    expect(polar.twsValues).toEqual([6, 12]);
    expect(polar.twaValues).toEqual([0, 52, 90]);
    expect(polar.data[1]).toEqual([0, 5.6, 6.9]);
  });

  it('rejects a table without rows', () => {
    expect(() => parsePolarCSV('twa,6,12\nfoo,1,2\n')).toThrow(/TWA rows/);
  });
});
