import { Component, ChangeDetectionStrategy, NgZone, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { combineLatest, map } from 'rxjs';
import { AlarmsFacadeService } from '../../features/alarms/services/alarms-facade.service';
import { AlarmSeverity, AlarmState, Alarm } from '../../core/models/alarm.models';
import { AppIconComponent, IconName } from '../../shared/components/app-icon/app-icon.component';
import { outsideZoneTicker } from '../../shared/rxjs/outside-zone-ticker';

type BannerSeverity = 'warning' | 'critical' | 'emergency';

interface BannerAlarm {
  id: string;
  type: string;
  message: string;
  severity: BannerSeverity;
  state: AlarmState;
  timestamp: number;
}

interface AlarmBannerVm {
  empty: boolean;
  severity: BannerSeverity | null;
  topAlarm: {
    id: string;
    icon: IconName;
    message: string;
    canAcknowledge: boolean;
  } | null;
  count: number;
  ariaLive: 'polite' | 'assertive';
}

@Component({
  selector: 'app-alarm-banner',
  standalone: true,
  imports: [CommonModule, AppIconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (vm$ | async; as vm) {
      <div
        class="alarm-banner"
        [class.alarm-banner--empty]="vm.empty"
        [class.alarm-banner--has-alarms]="!vm.empty"
        [attr.aria-live]="vm.ariaLive"
        role="alert"
      >
        @if (!vm.empty && vm.topAlarm) {
          <div
            class="alarm-banner__inner"
            [attr.data-severity]="vm.severity"
          >
            <span class="alarm-banner__icon">
              <app-icon [name]="vm.topAlarm.icon" size="16"></app-icon>
            </span>

            <span class="alarm-banner__message">
              {{ vm.topAlarm.message }}
            </span>

            @if (vm.count > 1) {
              <span class="alarm-banner__count">
                +{{ vm.count - 1 }} more
              </span>
            }

            <span class="alarm-banner__actions">
              @if (vm.topAlarm.canAcknowledge) {
                <button
                  type="button"
                  class="alarm-banner__btn alarm-banner__btn--ack"
                  (click)="acknowledge(vm.topAlarm.id)"
                  aria-label="Acknowledge alarm"
                >
                  ACK
                </button>
              }
              <a
                class="alarm-banner__btn alarm-banner__btn--view"
                routerLink="/alarms"
                aria-label="View all alarms"
              >
                VIEW
              </a>
            </span>
          </div>
        }
      </div>
    }
  `,
  styleUrl: './alarm-banner.component.scss',
})
export class AlarmBannerComponent {
  private readonly facade = inject(AlarmsFacadeService);
  private readonly zone = inject(NgZone);
  private readonly now$ = outsideZoneTicker(this.zone, 1000);

  readonly vm$ = combineLatest([
    this.facade.activeAlarms$,
    this.now$,
  ]).pipe(
    map(([alarms, _now]) => {
      const bannerAlarms = alarms.map((a) => this.toBannerAlarm(a));
      const severityRank: Record<BannerSeverity, number> = {
        warning: 1,
        critical: 2,
        emergency: 3,
      };

      const sorted = [...bannerAlarms].sort((a, b) => {
        const rank = severityRank[b.severity] - severityRank[a.severity];
        return rank !== 0 ? rank : b.timestamp - a.timestamp;
      });

      const count = sorted.length;
      const first = sorted[0] ?? null;
      const severity = first ? first.severity : null;
      const ariaLive: 'polite' | 'assertive' =
        severity === 'critical' || severity === 'emergency' ? 'assertive' : 'polite';

      const topAlarm = first
        ? {
            id: first.id,
            icon: this.iconFor(first),
            message: first.message,
            canAcknowledge: first.state === AlarmState.Active,
          }
        : null;

      return { empty: count === 0, severity, topAlarm, count, ariaLive } satisfies AlarmBannerVm;
    }),
  );

  acknowledge(alarmId: string): void {
    this.facade.acknowledgeAlarm(alarmId);
  }

  private toBannerAlarm(alarm: Alarm): BannerAlarm {
    const severity: BannerSeverity =
      alarm.severity === AlarmSeverity.Emergency
        ? 'emergency'
        : alarm.severity === AlarmSeverity.Critical
          ? 'critical'
          : 'warning';

    return {
      id: alarm.id,
      type: alarm.type,
      message: alarm.message,
      severity,
      state: alarm.state,
      timestamp: alarm.timestamp,
    };
  }

  private iconFor(alarm: BannerAlarm): IconName {
    if (alarm.type === 'mob') return 'mob';
    if (alarm.severity === 'emergency') return 'alarm';
    if (alarm.severity === 'critical') return 'error';
    return 'alert-triangle';
  }
}
