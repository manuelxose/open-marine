import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PreferencesService } from '../../../../core/preferences/preferences.service';
import { ThemeService } from '../../../../core/theme/theme.service';

@Component({
  selector: 'app-display-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (prefs.preferences$ | async; as p) {
      <div class="settings-section">
        <h2>Display</h2>
        <div class="setting-item">
          <div class="setting-info">
            <span class="setting-label">Theme</span>
            <span class="setting-description">Day for sunlight, Dusk for twilight, Night to keep night vision.</span>
          </div>
          <div class="theme-toggle">
            <button
              type="button"
              class="theme-btn"
              [class.active]="p.theme === 'day'"
              (click)="theme.setTheme('day')"
            >
              Day
            </button>
            <button
              type="button"
              class="theme-btn"
              [class.active]="p.theme === 'dusk'"
              (click)="theme.setTheme('dusk')"
            >
              Dusk
            </button>
            <button
              type="button"
              class="theme-btn"
              [class.active]="p.theme === 'night'"
              (click)="theme.setTheme('night')"
            >
              Night
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styleUrl: './display-settings.component.scss',
})
export class DisplaySettingsComponent {
  readonly prefs = inject(PreferencesService);
  readonly theme = inject(ThemeService);
}
