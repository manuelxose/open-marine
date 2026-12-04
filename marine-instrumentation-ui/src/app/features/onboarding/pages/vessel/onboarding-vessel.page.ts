import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { VesselProfileService } from '../../../../state/vessel/vessel-profile.service';
import { PreferencesService } from '../../../../core/preferences/preferences.service';
import type {
  SpeedUnit,
  DepthUnit,
  ThemeMode,
} from '../../../../core/preferences/preferences.schema';
import { AppStateService } from '../../../../state/app/app-state.service';

@Component({
  selector: 'app-onboarding-vessel',
  standalone: true,
  imports: [RouterLink, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './onboarding-vessel.page.html',
  styleUrl: './onboarding-vessel.page.scss',
})
export class OnboardingVesselPage {
  private readonly router = inject(Router);
  private readonly vesselProfile = inject(VesselProfileService);
  private readonly preferences = inject(PreferencesService);
  private readonly appState = inject(AppStateService);

  vesselName = '';
  mmsi = '';
  speedUnit: SpeedUnit = 'kn';
  depthUnit: DepthUnit = 'm';
  theme: ThemeMode = 'night';

  finish(): void {
    // Save vessel profile
    this.vesselProfile.update({
      name: this.vesselName.trim(),
      mmsi: this.mmsi.trim(),
    });

    // Save preferences
    this.preferences.setSpeedUnit(this.speedUnit);
    this.preferences.setDepthUnit(this.depthUnit);
    this.preferences.setTheme(this.theme);

    // Mark onboarding complete
    this.appState.completeOnboarding();

    // Navigate to chart (home)
    this.router.navigate(['/chart']);
  }
}
