import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

import { Alarm, AlarmState } from '../../../core/models/alarm.models';
import { formatDataAge, formatUtcClock } from '../../../core/formatting/formatters';
import { AppIconComponent } from '../app-icon/app-icon.component';
import { alarmIcon, alarmTone, severityLabel, stateLabel } from './alarm-presentation';
import { TranslatePipe } from '../../pipes/translate.pipe';

/**
 * One alert line, shared by the alarms page and the chart's alert centre.
 * An unacknowledged alarm's severity bar flashes; once acknowledged it holds steady.
 * There is no manual clear: an alarm ends when its condition does, and clearing a live one only re-raises it.
 */
@Component({
  selector: 'app-alarm-row',
  standalone: true,
  imports: [AppIconComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="row" [attr.data-tone]="tone" [class.is-unacked]="unacknowledged" [class.row--compact]="compact">
      <span class="bar" aria-hidden="true"></span>
      <app-icon class="icon" [name]="icon" [size]="compact ? 18 : 22" />
      <div class="text">
        <span class="message">{{ alarm.message | translate }}</span>
        <span class="meta">
          <span class="severity">{{ severity | translate }}</span>
          <span>{{ state | translate }}</span>
          <span class="time">{{ raisedAt }} · {{ '{time} ago' | translate: { time: age } }}</span>
        </span>
      </div>
      <div class="actions">
        @if (unacknowledged) {
          <button type="button" class="btn btn--primary" (click)="acknowledge.emit(alarm.id)">{{ 'Acknowledge' | translate }}</button>
        }
      </div>
    </div>
  `,
  styleUrl: './alarm-row.component.css',
})
export class AlarmRowComponent {
  @Input({ required: true }) alarm!: Alarm;
  /** Current time, from the parent's clock, so the elapsed time keeps counting. */
  @Input() now = Date.now();
  @Input() compact = false;
  @Output() readonly acknowledge = new EventEmitter<string>();

  get tone() {
    return alarmTone(this.alarm.severity);
  }
  get icon() {
    return alarmIcon(this.alarm);
  }
  get severity() {
    return severityLabel(this.alarm.severity);
  }
  get state() {
    return stateLabel(this.alarm.state);
  }
  get unacknowledged() {
    return this.alarm.state === AlarmState.Active;
  }
  get raisedAt() {
    return formatUtcClock(this.alarm.timestamp);
  }
  get age() {
    return formatDataAge(this.now - this.alarm.timestamp);
  }
}
