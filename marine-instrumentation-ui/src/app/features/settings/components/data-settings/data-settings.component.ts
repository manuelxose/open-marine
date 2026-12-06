import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { OnboardingService } from '../../../onboarding/wizard/onboarding.service';

@Component({
  selector: 'app-data-settings',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="settings-section">
      <h2>Data &amp; Privacy</h2>

      <div class="setting-item">
        <div class="setting-info">
          <span class="setting-label">Reset Onboarding</span>
          <span class="setting-description">Show the setup wizard again on next launch.</span>
        </div>
        <button type="button" class="action-btn" (click)="resetOnboarding()">Reset</button>
      </div>

      <div class="setting-item">
        <div class="setting-info">
          <span class="setting-label">Clear Cached Tiles</span>
          <span class="setting-description"
            >Remove locally stored map tiles. They will be re-downloaded as needed.</span
          >
        </div>
        <button type="button" class="action-btn" (click)="clearTileCache()">Clear</button>
      </div>

      <div class="setting-item">
        <div class="setting-info">
          <span class="setting-label">Clear All Preferences</span>
          <span class="setting-description"
            >Reset all settings to defaults. This cannot be undone.</span
          >
        </div>
        <button type="button" class="action-btn action-btn--danger" (click)="clearAllData()">
          Clear All
        </button>
      </div>
    </div>
  `,
  styleUrl: './data-settings.component.scss',
})
export class DataSettingsComponent {
  private readonly onboarding = inject(OnboardingService);

  resetOnboarding(): void {
    this.onboarding.reset();
  }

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
    if (confirm('Are you sure? This will reset all settings to defaults.')) {
      localStorage.clear();
      location.reload();
    }
  }
}
