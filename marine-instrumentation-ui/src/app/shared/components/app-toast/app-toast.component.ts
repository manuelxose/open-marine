import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';

import { AppIconComponent, IconName } from '../app-icon/app-icon.component';
import { ToastConfig } from './app-toast.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-toast',
  standalone: true,
  imports: [AppIconComponent, TranslatePipe],
  template: `
    <div class="toast" [class]="'toast-' + config.type" role="alert">
      <div class="toast-icon">
        <app-icon [name]="iconName" [size]="20" />
      </div>

      <div class="toast-content">
        <span class="message">{{ config.message | translate }}</span>
      </div>

      @if (config.action) {
        <button class="action-btn" (click)="onAction()">
          {{ config.action.label | translate }}
        </button>
      }

      <button class="close-btn" (click)="dismiss.emit()" [attr.aria-label]="'Dismiss' | translate">
        <app-icon name="x" [size]="16" />
      </button>
    </div>
  `,
  styleUrls: ['./app-toast.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppToastComponent {
  @Input({ required: true }) config!: ToastConfig;
  @Output() dismiss = new EventEmitter<void>();

  get iconName(): IconName {
    switch (this.config.type) {
      case 'success':
        return 'check';
      case 'warning':
        return 'alert-triangle';
      case 'error':
        return 'alert-triangle';
      default:
        return 'info' as any; // Using accessible icon or 'info' if added
    }
  }

  onAction() {
    if (this.config.action?.callback) {
      this.config.action.callback();
    }
    this.dismiss.emit();
  }
}
