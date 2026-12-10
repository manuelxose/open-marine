import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  ALARM_SETTINGS_PRESETS,
  AlarmSettings,
  AlarmSettingsPresetId,
  AlarmSettingsService,
} from '../../../../state/alarms/alarm-settings.service';
import { AppToggleComponent } from '../../../../shared/components/app-toggle/app-toggle.component';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-alarm-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, AppToggleComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './alarm-settings.component.html',
  styleUrl: '../../settings-panel.scss',
})
export class AlarmSettingsComponent {
  readonly alarmSettings = inject(AlarmSettingsService);
  readonly presetOptions = ALARM_SETTINGS_PRESETS;

  applyPreset(presetId: AlarmSettingsPresetId): void {
    this.alarmSettings.applyPreset(presetId);
  }

  updateNumericSetting(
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
    this.alarmSettings.update({ [key]: rounded } as Partial<AlarmSettings>);
  }
}
