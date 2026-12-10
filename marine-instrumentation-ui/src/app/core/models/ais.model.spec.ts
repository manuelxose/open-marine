import { describe, expect, it } from 'vitest';
import { AisNavStatus, aisNavStatusLabel, formatAisSpeed, formatTcpa } from './ais.model';

describe('AIS display values', () => {
  it('shows target speed in knots, not in the m/s it arrives in', () => {
    expect(formatAisSpeed(5)).toBe('9.7 kn');
    expect(formatAisSpeed(undefined)).toBe('--');
  });

  it('shows the time to CPA in minutes, not in the seconds it arrives in', () => {
    expect(formatTcpa(480)).toBe('8 min');
    expect(formatTcpa(45)).toBe('45 s');
    expect(formatTcpa(-10)).toBe('passed');
    expect(formatTcpa(undefined)).toBe('--');
  });

  it('names the navigation status, including engine (0)', () => {
    expect(aisNavStatusLabel(AisNavStatus.UnderWayUsingEngine)).toBe('Under way, engine');
    expect(aisNavStatusLabel(undefined)).toBe('Status unknown');
  });
});
