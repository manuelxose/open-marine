import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PerformanceService } from '../../../performance/performance.service';
import { AppToastService } from '../../../../shared/components/app-toast/app-toast.service';
import {
  VesselProfileService,
  type VesselProfile,
} from '../../../../state/vessel/vessel-profile.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { LanguageService } from '../../../../core/services/language.service';

@Component({
  selector: 'app-vessel-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './vessel-settings.component.html',
  styleUrl: '../../settings-panel.scss',
})
export class VesselSettingsComponent {
  private readonly language = inject(LanguageService);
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
      (polar) => this.toast.show({ message: this.language.translate('Polar {name} loaded', { name: polar.vesselName }), type: 'success' }),
      (err: unknown) => this.toast.show({
        message: this.language.translate('Could not read {file}: {reason}', {
          file: file.name,
          reason: this.language.translate(err instanceof Error ? err.message : String(err)),
        }),
        type: 'error',
      }),
    );
  }
}
