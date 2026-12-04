import { Component, ChangeDetectionStrategy, Input, Output, EventEmitter } from '@angular/core';

import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';

@Component({
  selector: 'app-fullscreen-toggle',
  standalone: true,
  imports: [AppIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      class="fullscreen-btn"
      [class.is-fullscreen]="isFullscreen"
      (click)="toggle.emit()"
      [title]="isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'"
      aria-label="Toggle Fullscreen"
    >
      <span class="fullscreen-btn__icon">
        <app-icon [name]="isFullscreen ? 'minimize' : 'maximize'" [size]="18" />
      </span>
    </button>
  `,
  styleUrl: './fullscreen-toggle.component.scss',
})
export class FullscreenToggleComponent {
  @Input() isFullscreen = false;
  @Output() toggle = new EventEmitter<void>();
}
