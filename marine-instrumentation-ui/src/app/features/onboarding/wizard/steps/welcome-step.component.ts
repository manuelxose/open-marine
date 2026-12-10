import { Component, ChangeDetectionStrategy, output } from '@angular/core';
import { BrandLogoComponent } from '../../../../shared/components/brand-logo/brand-logo.component';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-welcome-step',
  standalone: true,
  imports: [TranslatePipe, BrandLogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="welcome-step">
      <h1 class="welcome-logo"><app-brand-logo /></h1>
      <p class="welcome-desc">{{ 'onboarding.welcome.desc' | translate }}</p>

      <ul class="feature-list">
        <li>
          <span>{{ 'onboarding.welcome.feature1' | translate }}</span>
        </li>
        <li>
          <span>{{ 'onboarding.welcome.feature2' | translate }}</span>
        </li>
        <li>
          <span>{{ 'onboarding.welcome.feature3' | translate }}</span>
        </li>
        <li>
          <span>{{ 'onboarding.welcome.feature4' | translate }}</span>
        </li>
      </ul>

      <div class="wizard-nav">
        <button class="btn-primary" (click)="next.emit()">
          {{ 'onboarding.welcome.getStarted' | translate }} →
        </button>
      </div>

      <button class="skip-link" (click)="skip.emit()">
        {{ 'onboarding.welcome.skipSetup' | translate }}
      </button>
    </div>
  `,
  styleUrl: './welcome-step.component.scss',
})
export class WelcomeStepComponent {
  next = output();
  skip = output();
}
