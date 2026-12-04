import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-shared-panel-card',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './panel-card.component.html',
  styleUrls: ['./panel-card.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelCardComponent {
  @Input() title = '';
  @Input() subtitle = '';
  @Input() statusLabel = '';
  @Input() statusTone: 'ok' | 'warn' | 'alert' | 'neutral' = 'neutral';
  @Input() quality: 'good' | 'warn' | 'stale' | 'missing' | null = null;
  @Input() loading = false;
  @Input() error: string | undefined;
}
