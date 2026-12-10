import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PreferencesService } from '../../../../core/preferences/preferences.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-units-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (prefs.preferences$ | async; as p) {
      <div class="settings-section">
        <div class="setting-item">
          <div class="setting-info">
            <span class="setting-label">{{ 'Speed' | translate }}</span>
            <span class="setting-description"
              >{{ 'Boat and wind speeds on every page.' | translate }}</span
            >
          </div>
          <select
        [attr.aria-label]="'Speed' | translate"
            class="mfd-field setting-field"
            [ngModel]="p.units.speed"
            (ngModelChange)="prefs.setSpeedUnit($event)"
          >
            <option value="kn">{{ 'Knots (kn)' | translate }}</option>
            <option value="km/h">km/h</option>
            <option value="m/s">m/s</option>
          </select>
        </div>
        <div class="setting-item">
          <div class="setting-info">
            <span class="setting-label">{{ 'Depth' | translate }}</span>
            <span class="setting-description">{{ 'Every depth reading.' | translate }}</span>
          </div>
          <select
        [attr.aria-label]="'Depth' | translate"
            class="mfd-field setting-field"
            [ngModel]="p.units.depth"
            (ngModelChange)="prefs.setDepthUnit($event)"
          >
            <option value="m">{{ 'Metres (m)' | translate }}</option>
            <option value="ft">{{ 'Feet (ft)' | translate }}</option>
          </select>
        </div>
      </div>
    }
  `,
  styleUrl: '../../settings-panel.scss',
})
export class UnitsSettingsComponent {
  readonly prefs = inject(PreferencesService);
}
