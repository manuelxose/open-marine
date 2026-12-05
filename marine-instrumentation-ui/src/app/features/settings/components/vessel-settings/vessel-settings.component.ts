import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  VesselProfileService,
  type VesselProfile,
} from '../../../../state/vessel/vessel-profile.service';

@Component({
  selector: 'app-vessel-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './vessel-settings.component.html',
  styleUrl: './vessel-settings.component.scss',
})
export class VesselSettingsComponent {
  readonly vesselProfile = inject(VesselProfileService);

  update(partial: Partial<VesselProfile>): void {
    this.vesselProfile.update(partial);
  }
}
