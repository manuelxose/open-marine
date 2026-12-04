import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-onboarding-welcome',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="onboarding-page">
      <div class="onboarding-card">
        <div class="onboarding-logo" aria-hidden="true">
          <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24"
               fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <path d="M12 2v20"/>
            <path d="M2 12h20"/>
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10"/>
            <path d="M12 2a15.3 15.3 0 0 0-4 10 15.3 15.3 0 0 0 4 10"/>
          </svg>
        </div>

        <h1 class="onboarding-title">Open Marine Instrumentation</h1>
        <p class="onboarding-subtitle">Professional Marine Navigation</p>

        <p class="onboarding-description">
          Chart plotting, live instruments, alarm management and autopilot control —
          all in one open&#8209;source Glass Bridge application powered by Signal&nbsp;K.
        </p>

        <div class="onboarding-features">
          <div class="feature-chip">
            <span class="feature-icon">🗺️</span>
            <span>Chart Plotter</span>
          </div>
          <div class="feature-chip">
            <span class="feature-icon">📡</span>
            <span>Live Instruments</span>
          </div>
          <div class="feature-chip">
            <span class="feature-icon">🔔</span>
            <span>Smart Alarms</span>
          </div>
          <div class="feature-chip">
            <span class="feature-icon">⚓</span>
            <span>Anchor Watch</span>
          </div>
        </div>

        <a class="onboarding-btn onboarding-btn--primary" routerLink="/onboarding/connection">
          Get Started
        </a>
      </div>
    </div>
  `,
  styleUrl: './onboarding-welcome.page.scss',
})
export class OnboardingWelcomePage {}
