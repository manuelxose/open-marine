import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  OnInit,
  OnDestroy,
  output,
} from '@angular/core';

import { Subscription } from 'rxjs';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { SignalKClientService } from '../../../../data-access/signalk/signalk-client.service';

@Component({
  selector: 'app-connection-step',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="connection-step">
      <h2 class="step-title">🔗 {{ 'onboarding.connection.title' | translate }}</h2>

      <!-- Server URL -->
      <div class="conn-group">
        <label class="conn-label">{{ 'onboarding.connection.serverUrl' | translate }}</label>
        <input
          type="url"
          class="conn-input"
          [value]="serverUrl()"
          (input)="onUrlChange($event)"
          placeholder="http://localhost:3000"
        />
      </div>

      <!-- Connection status -->
      <div class="conn-status">
        <div class="status-row">
          <span class="conn-label">{{ 'onboarding.connection.status' | translate }}:</span>
          <span class="status-indicator" [class.connected]="isConnected()">
            <span class="status-dot"></span>
            {{
              isConnected()
                ? ('onboarding.connection.connected' | translate)
                : ('onboarding.connection.disconnected' | translate)
            }}
          </span>
        </div>
      </div>

      <p class="conn-hint">ℹ️ {{ 'onboarding.connection.hint' | translate }}</p>

      <div class="wizard-nav">
        <button class="btn-secondary" (click)="back.emit()">
          ← {{ 'onboarding.back' | translate }}
        </button>
        <button class="btn-primary" (click)="next.emit()">
          {{ 'onboarding.next' | translate }} →
        </button>
      </div>
    </div>
  `,
  styleUrl: './connection-step.component.scss',
})
export class ConnectionStepComponent implements OnInit, OnDestroy {
  next = output();
  back = output();

  private readonly signalK = inject(SignalKClientService);
  private sub?: Subscription;

  serverUrl = signal('http://localhost:3000');
  isConnected = signal(false);

  ngOnInit(): void {
    this.sub = this.signalK.connected$.subscribe((connected) => {
      this.isConnected.set(connected);
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  onUrlChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.serverUrl.set(value);
  }
}
