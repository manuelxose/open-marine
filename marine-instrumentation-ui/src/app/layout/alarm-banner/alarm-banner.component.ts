import { Component, ChangeDetectionStrategy, NgZone, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { combineLatest, map } from 'rxjs';
import { AlarmsFacadeService } from '../../features/alarms/services/alarms-facade.service';
import { AlarmState } from '../../core/models/alarm.models';
import { formatDataAge } from '../../core/formatting/formatters';
import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import {
  alarmIcon,
  alarmTone,
  severityLabel,
  sortAlarms,
} from '../../shared/components/alarm-row/alarm-presentation';
import { outsideZoneTicker } from '../../shared/rxjs/outside-zone-ticker';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/**
 * Bridge alert bar: the most severe active alarm, always one line, with its two actions.
 * Red alarms flash their severity block until acknowledged; warnings hold steady.
 */
@Component({
  selector: 'app-alarm-banner',
  standalone: true,
  imports: [CommonModule, AppIconComponent, RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (vm$ | async; as vm) {
      <div class="alarm-banner" [attr.aria-live]="vm.ariaLive" role="alert">
        @if (vm.top; as top) {
          <div class="bar" [attr.data-tone]="top.tone" [class.is-unacked]="top.unacknowledged">
            <span class="severity">
              <app-icon [name]="top.icon" [size]="20" />
              <span class="severity-label">{{ top.severity | translate }}</span>
            </span>
            <span class="message">{{ top.message | translate }}</span>
            <span class="meta">
              <span class="age">{{ top.age }}</span>
              @if (vm.count > 1) {
                <span class="more">{{ '+{n} more' | translate: { n: vm.count - 1 } }}</span>
              }
            </span>
            <span class="actions">
              @if (top.unacknowledged) {
                <button type="button" class="btn btn--primary" (click)="acknowledge(top.id)">{{ 'Acknowledge' | translate }}</button>
              }
              <a class="btn" routerLink="/alarms">{{ vm.count > 1 ? ('View all' | translate) : ('Details' | translate) }}</a>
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

  readonly vm$ = combineLatest([this.facade.activeAlarms$, this.now$]).pipe(
    map(([alarms]) => {
      const first = sortAlarms(alarms)[0];
      const tone = first ? alarmTone(first.severity) : null;
      return {
        count: alarms.length,
        ariaLive: tone === 'alarm' ? ('assertive' as const) : ('polite' as const),
        top: first
          ? {
              id: first.id,
              tone,
              icon: alarmIcon(first),
              severity: severityLabel(first.severity),
              message: first.message,
              age: formatDataAge(Date.now() - first.timestamp),
              unacknowledged: first.state === AlarmState.Active,
            }
          : null,
      };
    }),
  );

  acknowledge(alarmId: string): void {
    this.facade.acknowledgeAlarm(alarmId);
  }
}
