import { Alarm, AlarmSeverity, AlarmState } from '../../../core/models/alarm.models';
import type { IconName } from '../app-icon/app-icon.component';

/** Bridge-alert tone: red alarms (emergency, critical), amber warnings, neutral info. */
export type AlarmTone = 'alarm' | 'warning' | 'info';

export const ALARM_SEVERITY_RANK: Record<AlarmSeverity, number> = {
  [AlarmSeverity.Info]: 0,
  [AlarmSeverity.Warning]: 1,
  [AlarmSeverity.Critical]: 2,
  [AlarmSeverity.Emergency]: 3,
};

export function alarmTone(severity: AlarmSeverity): AlarmTone {
  if (severity === AlarmSeverity.Emergency || severity === AlarmSeverity.Critical) return 'alarm';
  return severity === AlarmSeverity.Warning ? 'warning' : 'info';
}

export function alarmIcon(alarm: Pick<Alarm, 'type' | 'severity'>): IconName {
  if (alarm.type === 'mob') return 'mob';
  switch (alarm.severity) {
    case AlarmSeverity.Emergency:
      return 'alarm';
    case AlarmSeverity.Critical:
      return 'alert-octagon';
    case AlarmSeverity.Warning:
      return 'alert-triangle';
    default:
      return 'info';
  }
}

export function severityLabel(severity: AlarmSeverity): string {
  switch (severity) {
    case AlarmSeverity.Emergency:
      return 'Emergency';
    case AlarmSeverity.Critical:
      return 'Alarm';
    case AlarmSeverity.Warning:
      return 'Warning';
    default:
      return 'Info';
  }
}

export function stateLabel(state: AlarmState): string {
  switch (state) {
    case AlarmState.Active:
      return 'Unacknowledged';
    case AlarmState.Acknowledged:
      return 'Acknowledged';
    case AlarmState.Silenced:
      return 'Silenced';
    case AlarmState.Resolved:
      return 'Resolved';
    case AlarmState.Inhibited:
      return 'Inhibited';
    case AlarmState.Cleared:
      return 'Cleared';
    default:
      return 'Inactive';
  }
}

/** Most severe first, newest first within a severity. */
export function sortAlarms<T extends Pick<Alarm, 'severity' | 'timestamp'>>(alarms: readonly T[]): T[] {
  return [...alarms].sort(
    (a, b) => ALARM_SEVERITY_RANK[b.severity] - ALARM_SEVERITY_RANK[a.severity] || b.timestamp - a.timestamp,
  );
}
