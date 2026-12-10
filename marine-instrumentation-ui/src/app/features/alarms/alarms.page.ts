import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { AlarmsFacadeService } from './services/alarms-facade.service';
import { AlarmState } from '../../core/models/alarm.models';
import { interval, map } from 'rxjs';
import {
  ALARM_SETTINGS_PRESETS,
  AlarmSettingsService,
  AlarmSettings,
  AlarmSettingsPresetId,
} from '../../state/alarms/alarm-settings.service';
import { AnchorWatchComponent } from './components/anchor-watch/anchor-watch.component';
import { AppModalComponent } from '../../shared/components/app-modal/app-modal.component';
import { AppToggleComponent } from '../../shared/components/app-toggle/app-toggle.component';
import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import { AlarmRowComponent } from '../../shared/components/alarm-row/alarm-row.component';
import { alarmTone, sortAlarms } from '../../shared/components/alarm-row/alarm-presentation';

@Component({
  selector: 'app-alarms-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslatePipe,
    AnchorWatchComponent,
    AppModalComponent,
    AppToggleComponent,
    AppIconComponent,
    AlarmRowComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './alarms.page.html',
  styleUrl: './alarms.page.scss',
})
export class AlarmsPage {
  private readonly facade = inject(AlarmsFacadeService);
  private readonly settingsService = inject(AlarmSettingsService);
  showSettings = false;
  readonly presetOptions = ALARM_SETTINGS_PRESETS;

  /** Ticks the elapsed times; nothing else on the page needs it. */
  readonly now = toSignal(interval(1000).pipe(map(() => Date.now())), { initialValue: Date.now() });

  readonly vm = toSignal(
    this.facade.activeAlarms$.pipe(
      map((active) => {
        const alarms = sortAlarms(active);
        return {
          alarms,
          alarmCount: alarms.filter((a) => alarmTone(a.severity) === 'alarm').length,
          warningCount: alarms.filter((a) => alarmTone(a.severity) === 'warning').length,
          unacknowledged: alarms.filter((a) => a.state === AlarmState.Active).length,
        };
      }),
    ),
    { initialValue: { alarms: [], alarmCount: 0, warningCount: 0, unacknowledged: 0 } },
  );

  readonly settings = toSignal(this.settingsService.settings$, {
    initialValue: this.settingsService.snapshot,
  });

  onAcknowledge(id: string): void {
    this.facade.acknowledgeAlarm(id);
  }

  acknowledgeAll(): void {
    for (const alarm of this.vm().alarms) {
      if (alarm.state === AlarmState.Active) this.facade.acknowledgeAlarm(alarm.id);
    }
  }

  toggleSetting(key: keyof AlarmSettings, value: boolean): void {
    this.settingsService.update({ [key]: !!value } as Partial<AlarmSettings>);
  }

  applyPreset(presetId: AlarmSettingsPresetId): void {
    this.settingsService.applyPreset(presetId);
  }

  updateSetting(
    key: keyof AlarmSettings,
    value: number,
    min: number,
    max: number,
    decimals: number,
  ): void {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return;
    }
    const clamped = Math.min(max, Math.max(min, numeric));
    const rounded = decimals >= 0 ? Number(clamped.toFixed(decimals)) : clamped;
    this.settingsService.update({ [key]: rounded } as Partial<AlarmSettings>);
  }
}
