import { siToDisplayUnits } from './instrument-widget.component';

describe('siToDisplayUnits', () => {
  const cases: Array<[number, string, number]> = [
    [5, 'kts', 9.7192],
    [Math.PI, '°', 180],
    [293.15, '°C', 20],
    [50, 'RPM', 3000],
    [101325, 'hPa', 1013.25],
    [300000, 'bar', 3],
    [0.42, '%', 42],
    [1852, 'NM', 1],
    [7200, 'h', 2],
    [12.6, 'V', 12.6],
  ];

  it.each(cases)('%s SI → %s', (si, unit, expected) => {
    expect(siToDisplayUnits(si, unit)).toBeCloseTo(expected, 3);
  });

  it('wraps negative headings into 0–360', () => {
    expect(siToDisplayUnits(-Math.PI / 2, '°T', true)).toBeCloseTo(270, 3);
  });
});
