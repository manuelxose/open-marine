import { formatBowAngle, formatDataAge, formatUtcClock } from './formatters';

describe('formatDataAge', () => {
  it('reads seconds, minutes and hours', () => {
    expect(formatDataAge(400)).toBe('0 s');
    expect(formatDataAge(42_000)).toBe('42 s');
    expect(formatDataAge(185_000)).toBe('3 min');
    expect(formatDataAge(2 * 3_600_000)).toBe('2 h');
  });

  it('formats event times in UTC', () => {
    expect(formatUtcClock(Date.UTC(2026, 0, 1, 14, 5, 9))).toBe('14:05:09 UTC');
  });
});

describe('formatBowAngle', () => {
  const at = (degrees: number) => formatBowAngle((degrees * Math.PI) / 180);

  it('reads 0–180 with the side, for signed and 0–360 input', () => {
    expect(at(69)).toEqual({ value: '069', unit: '°S' });
    expect(at(248)).toEqual({ value: '112', unit: '°P' });
    expect(at(-112)).toEqual({ value: '112', unit: '°P' });
  });

  it('has no side dead ahead, dead astern or without data', () => {
    expect(at(359.8)).toEqual({ value: '000', unit: '°' });
    expect(at(180)).toEqual({ value: '180', unit: '°' });
    expect(formatBowAngle(null)).toEqual({ value: '--', unit: '°' });
  });
});
