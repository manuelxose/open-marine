import { AlarmSeverity } from '../../../core/models/alarm.models';
import { alarmTone, sortAlarms } from './alarm-presentation';

describe('alarm presentation', () => {
  it('puts the most severe alarm first, and the newest first within a severity', () => {
    const sorted = sortAlarms([
      { id: 'old-warning', severity: AlarmSeverity.Warning, timestamp: 1 },
      { id: 'new-warning', severity: AlarmSeverity.Warning, timestamp: 9 },
      { id: 'critical', severity: AlarmSeverity.Critical, timestamp: 2 },
      { id: 'emergency', severity: AlarmSeverity.Emergency, timestamp: 1 },
    ]);
    expect(sorted.map((a) => a.id)).toEqual(['emergency', 'critical', 'new-warning', 'old-warning']);
  });

  it('shows critical and emergency in red, warnings in amber', () => {
    expect(alarmTone(AlarmSeverity.Emergency)).toBe('alarm');
    expect(alarmTone(AlarmSeverity.Critical)).toBe('alarm');
    expect(alarmTone(AlarmSeverity.Warning)).toBe('warning');
    expect(alarmTone(AlarmSeverity.Info)).toBe('info');
  });
});
