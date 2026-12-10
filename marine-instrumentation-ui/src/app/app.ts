import { isPlatformBrowser } from '@angular/common';
import { Component, inject, OnInit, PLATFORM_ID } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { firstValueFrom, of } from 'rxjs';
import { filter, timeout, catchError } from 'rxjs/operators';
import { AppShellComponent } from './layout/app-shell/app-shell.component';
import { AppToastContainerComponent } from './shared/components/app-toast/app-toast-container/app-toast-container.component';
import { MOBAlertComponent } from './features/alarms/components/mob-alert/mob-alert.component';
import { SplashScreenComponent } from './core/splash/splash-screen.component';
import { SplashService } from './core/splash/splash.service';
import { OnboardingOverlayComponent } from './features/onboarding/wizard/onboarding-overlay.component';
import { OnboardingService } from './features/onboarding/wizard/onboarding.service';
import { TourHighlightComponent } from './features/onboarding/wizard/tour/tour-highlight.component';
import { SignalKClientService } from './data-access/signalk/signalk-client.service';
import { VesselEnrichmentService } from './data-access/vessel-enrichment/vessel-enrichment.service';
import { SignalKHostDetectorService } from './core/services/signalk-host-detector.service';
import { EnvironmentStateService } from './core/services/environment-state.service';
import { buildEnvironment } from './core/config/app-environment.token';

import { PreferencesService } from './core/preferences/preferences.service';
import { LanguageService } from './core/services/language.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    AppShellComponent,
    AppToastContainerComponent,
    MOBAlertComponent,
    SplashScreenComponent,
    OnboardingOverlayComponent,
    TourHighlightComponent,
  ],
  template: `
    <!-- Layer 1: Splash Screen -->
    @if (showSplash()) {
      <app-splash-screen />
    }

    <!-- Layer 2: App (rendered after splash) -->
    @if (!showSplash()) {
      <!-- Layer 2a: Onboarding overlay (first visit) -->
      @if (showOnboarding()) {
        <app-onboarding-overlay />
      }

      <!-- Layer 2b: App shell -->
      <app-app-shell></app-app-shell>
      @if (!showOnboarding()) {
        <app-mob-alert></app-mob-alert>
      }
      <app-toast-container></app-toast-container>

      <!-- Layer 2c: Tour highlight (when active) -->
      <app-tour-highlight />
    }
  `,
})
export class AppComponent implements OnInit {
  private readonly language = inject(LanguageService);
  private readonly platformId = inject(PLATFORM_ID);

  private readonly splash = inject(SplashService);
  private readonly onboarding = inject(OnboardingService);
  private readonly signalK = inject(SignalKClientService);
  private readonly enrichmentService = inject(VesselEnrichmentService);
  private readonly hostDetector = inject(SignalKHostDetectorService);
  private readonly envState = inject(EnvironmentStateService);

  readonly showSplash = toSignal(this.splash.visible$, { initialValue: true });
  readonly showOnboarding = toSignal(this.onboarding.shouldShowOnboarding$, {
    initialValue: false,
  });

  constructor() {
    // PreferencesService owns the theme: resolving it here applies it before the splash paints.
    inject(PreferencesService);
  }

  async ngOnInit(): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    setTimeout(() => this.enrichmentService.purgeExpiredCache(), 5000);

    // Drive splash status messages
    this.splash.updateStatus('Loading instruments...');

    // Brief delay for visual pacing
    await new Promise((resolve) => setTimeout(resolve, 400));

    // ── Phase 1: Auto-detect Signal K host ──────────────────────────────
    this.splash.updateStatus('Searching for Signal K server...');
    const signalKHost = await this.hostDetector.detect();

    const env = buildEnvironment(signalKHost);
    this.envState.updateEnv(env);
    this.splash.updateStatus(this.language.translate('Connecting to {host}...', { host: signalKHost }));

    // ── Phase 2: Connect to detected host ───────────────────────────────
    this.signalK.connect(env.signalKWsUrl);

    // Wait for Signal K connection or timeout
    await firstValueFrom(
      this.signalK.connected$.pipe(
        filter((c) => c === true),
        timeout(3000),
        catchError(() => of(false)),
      ),
    );

    this.splash.updateStatus('Ready');
    await this.splash.hideSplash();
  }
}
