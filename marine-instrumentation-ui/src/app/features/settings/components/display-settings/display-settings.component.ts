import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PreferencesService } from '../../../../core/preferences/preferences.service';
import { ThemeService } from '../../../../core/theme/theme.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-display-settings',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (prefs.preferences$ | async; as p) {
      <div class="setting-item">
        <div class="setting-info">
          <span class="setting-label">{{ 'Theme' | translate }}</span>
          <span class="setting-description">{{ 'Day for sunlight, dusk for twilight, night to keep your night vision.' | translate }}</span>
        </div>
        <div class="setting-control" role="group" [attr.aria-label]="'Theme' | translate">
          <button type="button" class="mfd-btn" [attr.aria-pressed]="p.theme === 'day'" (click)="theme.setTheme('day')">{{ 'Day' | translate }}</button>
          <button type="button" class="mfd-btn" [attr.aria-pressed]="p.theme === 'dusk'" (click)="theme.setTheme('dusk')">{{ 'Dusk' | translate }}</button>
          <button type="button" class="mfd-btn" [attr.aria-pressed]="p.theme === 'night'" (click)="theme.setTheme('night')">{{ 'Night' | translate }}</button>
        </div>
      </div>
    }
  `,
  styleUrl: '../../settings-panel.scss',
})
export class DisplaySettingsComponent {
  readonly prefs = inject(PreferencesService);
  readonly theme = inject(ThemeService);
}
