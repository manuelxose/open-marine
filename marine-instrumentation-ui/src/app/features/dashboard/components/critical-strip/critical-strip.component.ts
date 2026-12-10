import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import type { CriticalStripVm } from '../../types/dashboard-vm';

@Component({
  selector: 'app-dashboard-critical-strip',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './critical-strip.component.html',
  styleUrls: ['./critical-strip.component.css'],
})
export class CriticalStripComponent {
  @Input({ required: true }) vm!: CriticalStripVm;

  readonly placeholders = Array.from({ length: 6 });
}
