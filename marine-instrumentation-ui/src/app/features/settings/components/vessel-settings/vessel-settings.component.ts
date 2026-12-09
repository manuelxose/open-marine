import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PerformanceService } from '../../../performance/performance.service';
import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';
import { AppToastService } from '../../../../shared/components/app-toast/app-toast.service';
import {
  VesselProfileService,
  type VesselProfile,
} from '../../../../state/vessel/vessel-profile.service';

@Component({
  selector: 'app-vessel-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, AppButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './vessel-settings.component.html',
  styleUrl: './vessel-settings.component.scss',
})
export class VesselSettingsComponent {
  readonly vesselProfile = inject(VesselProfileService);

  readonly performance = inject(PerformanceService);
  private readonly toast = inject(AppToastService);

  update(partial: Partial<VesselProfile>): void {
    this.vesselProfile.update(partial);
  }

  onPolarFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // the same file can be picked again after fixing it
    if (!file) return;
    this.performance.importFile(file).then(
      (polar) => this.toast.show({ message: `Polar ${polar.vesselName} loaded`, type: 'success' }),
      (err: unknown) => this.toast.show({
        message: `Could not read ${file.name}: ${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      }),
    );
  }
}
