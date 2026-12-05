import { Component, ElementRef, HostListener, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { map } from 'rxjs';
import { AlarmsFacadeService } from '../../../alarms/services/alarms-facade.service';
import { Alarm, AlarmSeverity, AlarmState } from '../../../../core/models/alarm.models';
import {
  AppBadgeComponent,
  BadgeVariant,
} from '../../../../shared/components/app-badge/app-badge.component';

interface AlarmListItemVm {
  id: string;
  message: string;
  severity: AlarmSeverity;
  state: AlarmState;
}

interface AlarmWidgetVm {
  alarms: AlarmListItemVm[];
  count: number;
  countLabel: string;
  highestSeverity: AlarmSeverity | null;
  unacknowledgedCount: number;
  pulse: boolean;
  variant: BadgeVariant;
  ariaLabel: string;
}

const ALARM_SEVERITY_RANK: Record<AlarmSeverity, number> = {
  [AlarmSeverity.Info]: 0,
  [AlarmSeverity.Warning]: 1,
  [AlarmSeverity.Critical]: 2,
  [AlarmSeverity.Emergency]: 3,
};

@Component({
  selector: 'app-alarm-status-widget',
  standalone: true,
  imports: [AppBadgeComponent],
  templateUrl: './alarm-status-widget.component.html',
  styleUrl: './alarm-status-widget.component.scss',
})
export class AlarmStatusWidgetComponent {
  private readonly facade = inject(AlarmsFacadeService);
  private readonly router = inject(Router);
  private readonly hostRef = inject(ElementRef<HTMLElement>);

  readonly alarmState = AlarmState;
  readonly panelOpen = signal(false);

  readonly vm = toSignal(this.facade.activeAlarms$.pipe(map((alarms) => this.toVm(alarms))), {
    initialValue: this.toVm([]),
  });

  togglePanel(event: MouseEvent): void {
    event.stopPropagation();
    this.panelOpen.set(!this.panelOpen());
  }

  acknowledge(alarmId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.facade.acknowledgeAlarm(alarmId);
  }

  clear(alarmId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.facade.clearAlarm(alarmId);
  }

  acknowledgeAll(event: MouseEvent): void {
    event.stopPropagation();
    for (const alarm of this.vm().alarms) {
      if (alarm.state === AlarmState.Active) {
        this.facade.acknowledgeAlarm(alarm.id);
      }
    }
  }

  openAlarmsPage(event: MouseEvent): void {
    event.stopPropagation();
    this.panelOpen.set(false);
    this.router.navigate(['/alarms']);
  }

  severityLabel(severity: AlarmSeverity): string {
    switch (severity) {
      case AlarmSeverity.Emergency:
        return 'Emergency';
      case AlarmSeverity.Critical:
        return 'Critical';
      case AlarmSeverity.Warning:
        return 'Warning';
      case AlarmSeverity.Info:
      default:
        return 'Info';
    }
  }

  stateLabel(state: AlarmState): string {
    switch (state) {
      case AlarmState.Active:
        return 'Active';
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
      case AlarmState.Inactive:
      default:
        return 'Inactive';
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.panelOpen()) {
      return;
    }

    const target = event.target as Node | null;
    if (target && this.hostRef.nativeElement.contains(target)) {
      return;
    }

    this.panelOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    this.panelOpen.set(false);
  }

  private toVm(alarms: Alarm[]): AlarmWidgetVm {
    const sorted = [...alarms].sort((a, b) => {
      const severityDiff = ALARM_SEVERITY_RANK[b.severity] - ALARM_SEVERITY_RANK[a.severity];
      return severityDiff !== 0 ? severityDiff : b.timestamp - a.timestamp;
    });

    const highestSeverity = sorted.length > 0 ? (sorted[0]?.severity ?? null) : null;
    const count = sorted.length;
    const unacknowledgedCount = sorted.filter((alarm) => alarm.state === AlarmState.Active).length;

    return {
      alarms: sorted.map((alarm) => ({
        id: alarm.id,
        message: alarm.message,
        severity: alarm.severity,
        state: alarm.state,
      })),
      count,
      countLabel: count > 99 ? '99+' : String(count),
      highestSeverity,
      unacknowledgedCount,
      pulse:
        unacknowledgedCount > 0 &&
        (highestSeverity === AlarmSeverity.Critical || highestSeverity === AlarmSeverity.Emergency),
      variant: this.toBadgeVariant(highestSeverity),
      ariaLabel:
        count === 0 ? 'No active alarms' : `${count} active ${count === 1 ? 'alarm' : 'alarms'}`,
    };
  }

  private toBadgeVariant(severity: AlarmSeverity | null): BadgeVariant {
    switch (severity) {
      case AlarmSeverity.Critical:
      case AlarmSeverity.Emergency:
        return 'danger';
      case AlarmSeverity.Warning:
        return 'warning';
      case AlarmSeverity.Info:
        return 'info';
      default:
        return 'neutral';
    }
  }
}
