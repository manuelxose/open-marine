import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { LanguageService } from '../../../../core/services/language.service';

@Component({
  selector: 'app-data-settings',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="settings-section">
      <div class="setting-item">
        <div class="setting-info">
          <span class="setting-label">{{ 'Cached chart tiles' | translate }}</span>
          <span class="setting-description"
            >{{ 'Frees space on this device. Tiles download again when needed.' | translate }}</span
          >
        </div>
        <button type="button" class="mfd-btn" (click)="clearTileCache()">{{ 'Clear' | translate }}</button>
      </div>

      <div class="setting-item">
        <div class="setting-info">
          <span class="setting-label">{{ 'All settings on this device' | translate }}</span>
          <span class="setting-description"
            >{{ 'Back to the defaults, including dashboards, polar and autopilot token. This cannot be undone.' | translate }}</span
          >
        </div>
        <button type="button" class="mfd-btn mfd-btn--danger" (click)="clearAllData()">
          {{ 'Reset' | translate }}
        </button>
      </div>
    </div>
  `,
  styleUrl: '../../settings-panel.scss',
})
export class DataSettingsComponent {
  private readonly language = inject(LanguageService);
  clearTileCache(): void {
    if ('caches' in window) {
      caches.keys().then((names) => {
        for (const name of names) {
          if (name.includes('tile') || name.includes('osm') || name.includes('openseamap')) {
            caches.delete(name);
          }
        }
      });
    }
  }

  clearAllData(): void {
    if (confirm(this.language.translate('Are you sure? This will reset all settings to defaults.'))) {
      localStorage.clear();
      location.reload();
    }
  }
}
