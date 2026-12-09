import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BehaviorSubject } from 'rxjs';
import {
  testSignalKConnection,
  type ConnectionTestResult,
  type ConnectionTestStatus as TestStatus,
} from '../../../../data-access/signalk/signalk-connection-test';

const TEST_MESSAGES: Record<ConnectionTestResult, string> = {
  connected: 'Connected successfully.',
  timeout: 'Connection timed out after 5 seconds.',
  unreachable: 'Unable to connect. Check the URL and try again.',
  'invalid-url': 'Invalid URL format.',
};
import { SignalKClientService } from '../../../../data-access/signalk/signalk-client.service';
import { NetworkStatusService } from '../../../../core/services/network-status.service';
import { APP_ENVIRONMENT } from '../../../../core/config/app-environment.token';
import { SignalKAutopilotService } from '../../../../data-access/signalk/autopilot/signalk-autopilot.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-connection-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './connection-settings.component.html',
  styleUrl: './connection-settings.component.scss',
})
export class ConnectionSettingsComponent {
  private readonly signalK = inject(SignalKClientService);
  private readonly networkStatus = inject(NetworkStatusService);
  private readonly env = inject(APP_ENVIRONMENT);

  readonly connected$ = this.signalK.connected$;
  readonly online$ = this.networkStatus.online$;

  readonly activeUrl = this.extractWsBase(this.env.signalKWsUrl);
  readonly activeHost = this.extractHostname(this.env.signalKWsUrl);

  testUrl = this.activeUrl;

  private readonly autopilot = inject(SignalKAutopilotService);
  autopilotToken = this.autopilot.getCommandToken();
  readonly tokenStatusKey = signal('');

  saveAutopilotToken(): void {
    const token = this.autopilotToken.trim();
    this.autopilot.setCommandToken(token);
    this.tokenStatusKey.set(token ? 'settings.autopilot_token.saved' : 'settings.autopilot_token.cleared');
  }

  readonly testStatus$ = new BehaviorSubject<TestStatus>('idle');
  readonly testMessage$ = new BehaviorSubject<string>('');

  async testConnection(): Promise<void> {
    if (this.testStatus$.value === 'testing') return;

    this.testStatus$.next('testing');
    this.testMessage$.next('Connecting…');

    const result = await testSignalKConnection(this.testUrl);
    this.testStatus$.next(result === 'connected' ? 'success' : 'error');
    this.testMessage$.next(TEST_MESSAGES[result]);
  }

  private extractWsBase(wsUrl: string): string {
    try {
      const url = new URL(wsUrl);
      return `${url.protocol}//${url.hostname}:${url.port || '3000'}`;
    } catch {
      return 'ws://localhost:3000';
    }
  }

  private extractHostname(wsUrl: string): string {
    try {
      return new URL(wsUrl).hostname;
    } catch {
      return 'localhost';
    }
  }
}
