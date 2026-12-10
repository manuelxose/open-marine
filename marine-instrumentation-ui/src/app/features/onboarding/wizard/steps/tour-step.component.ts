import { Component, ChangeDetectionStrategy, output } from '@angular/core';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-tour-step',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tour-step">
      <h2 class="step-title">🗺️ {{ 'onboarding.tour.title' | translate }}</h2>
      <p class="step-desc">{{ 'onboarding.tour.desc' | translate }}</p>

      <ul class="tour-preview-list">
        <li><span class="tour-icon">📊</span> <strong>{{ 'Dashboard' | translate }}</strong> — {{ 'onboarding.tour.preview.dashboard' | translate }}</li>
        <li><span class="tour-icon">🗺️</span> <strong>{{ 'Chart' | translate }}</strong> — {{ 'onboarding.tour.preview.chart' | translate }}</li>
        <li><span class="tour-icon">⚓</span> <strong>{{ 'Instruments' | translate }}</strong> — {{ 'onboarding.tour.preview.instruments' | translate }}</li>
        <li><span class="tour-icon">🔔</span> <strong>{{ 'Alarms' | translate }}</strong> — {{ 'onboarding.tour.preview.alarms' | translate }}</li>
        <li><span class="tour-icon">⚙️</span> <strong>{{ 'Settings' | translate }}</strong> — {{ 'onboarding.tour.preview.settings' | translate }}</li>
      </ul>

      <p class="tour-time">{{ 'onboarding.tour.time' | translate }}</p>

      <div class="wizard-nav">
        <button class="btn-primary" (click)="startTour.emit()">
          {{ 'onboarding.tour.startButton' | translate }} 🎯
        </button>
      </div>

      <button class="skip-link" (click)="skip.emit()">
        {{ 'onboarding.tour.skipButton' | translate }} →
      </button>
    </div>
  `,
  styleUrl: './tour-step.component.scss',
})
export class TourStepComponent {
  startTour = output();
  skip = output();
}
