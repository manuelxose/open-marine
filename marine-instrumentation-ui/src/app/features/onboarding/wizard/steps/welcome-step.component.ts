import { Component, ChangeDetectionStrategy, output } from '@angular/core';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-welcome-step',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="welcome-step">
      <div class="welcome-logo">
        <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="32" cy="32" r="30" stroke="currentColor" stroke-width="1.5" opacity="0.3"/>
          <circle cx="32" cy="32" r="24" stroke="currentColor" stroke-width="1" opacity="0.2"/>
          <line x1="32" y1="2" x2="32" y2="10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <line x1="32" y1="54" x2="32" y2="62" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <line x1="2" y1="32" x2="10" y2="32" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <line x1="54" y1="32" x2="62" y2="32" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          <line x1="10.8" y1="10.8" x2="15.5" y2="15.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.5"/>
          <line x1="48.5" y1="48.5" x2="53.2" y2="53.2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.5"/>
          <line x1="53.2" y1="10.8" x2="48.5" y2="15.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.5"/>
          <line x1="15.5" y1="48.5" x2="10.8" y2="53.2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity="0.5"/>
          <polygon points="32,12 35,30 32,28 29,30" fill="currentColor" opacity="0.9"/>
          <polygon points="32,52 35,34 32,36 29,34" fill="currentColor" opacity="0.35"/>
          <circle cx="32" cy="32" r="2.5" fill="currentColor"/>
          <text x="32" y="9" text-anchor="middle" font-size="5" font-weight="700" fill="currentColor" font-family="Space Grotesk, sans-serif">N</text>
        </svg>
      </div>

      <h1 class="welcome-title">Open Marine Instrumentation</h1>
      <p class="welcome-desc">{{ 'onboarding.welcome.desc' | translate }}</p>

      <ul class="feature-list">
        <li>
          <span class="feature-icon">📊</span>
          <span>{{ 'onboarding.welcome.feature1' | translate }}</span>
        </li>
        <li>
          <span class="feature-icon">🗺️</span>
          <span>{{ 'onboarding.welcome.feature2' | translate }}</span>
        </li>
        <li>
          <span class="feature-icon">🔔</span>
          <span>{{ 'onboarding.welcome.feature3' | translate }}</span>
        </li>
        <li>
          <span class="feature-icon">⚓</span>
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
