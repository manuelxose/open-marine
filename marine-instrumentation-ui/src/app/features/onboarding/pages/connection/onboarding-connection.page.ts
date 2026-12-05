import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { BehaviorSubject } from 'rxjs';
import {
  testSignalKConnection,
  type ConnectionTestResult,
  type ConnectionTestStatus as TestStatus,
} from '../../../../data-access/signalk/signalk-connection-test';

const TEST_MESSAGES: Record<ConnectionTestResult, string> = {
  connected: 'Connected to Signal K server.',
  timeout: 'Connection timed out after 5 seconds.',
  unreachable: 'Unable to connect. Check the URL and try again.',
  'invalid-url': 'Invalid URL format.',
};

@Component({
  selector: 'app-onboarding-connection',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './onboarding-connection.page.html',
  styleUrl: './onboarding-connection.page.scss',
})
export class OnboardingConnectionPage {
  private readonly router = inject(Router);

  serverUrl = this.defaultServerUrl();

  readonly testStatus$ = new BehaviorSubject<TestStatus>('idle');
  readonly statusMessage$ = new BehaviorSubject<string>('');

  async testConnection(): Promise<void> {
    if (this.testStatus$.value === 'testing') return;

    this.testStatus$.next('testing');
    this.statusMessage$.next('Connecting…');

    const result = await testSignalKConnection(this.serverUrl);
    this.testStatus$.next(result === 'connected' ? 'success' : 'error');
    this.statusMessage$.next(TEST_MESSAGES[result]);
  }

  skipWithDemo(): void {
    // Go to vessel page in demo mode
    this.router.navigate(['/onboarding/vessel'], {
      queryParams: { demo: true },
    });
  }

  private defaultServerUrl(): string {
    if (typeof window !== 'undefined' && window.location?.hostname) {
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      return `${protocol}://${window.location.hostname}:3000`;
    }

    return 'ws://localhost:3000';
  }
}
