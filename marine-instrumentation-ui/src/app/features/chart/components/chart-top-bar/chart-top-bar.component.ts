import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChartDataQuality, ChartTopBarVm } from '../../types/chart-vm';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { LanguageService } from '../../../../core/services/language.service';

/** The chart's navigation data bar: the readings a helm checks at a glance, in display units. */
@Component({
  selector: 'app-chart-top-bar',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chart-top-bar.component.html',
  styleUrls: ['./chart-top-bar.component.scss'],
})
export class ChartTopBarComponent {
  private readonly language = inject(LanguageService);
  @Input({ required: true }) vm!: ChartTopBarVm;
  /** Display-unit readings from the page (Settings units); null when there is no data. */
  @Input() sog: number | null = null;
  @Input() depth: number | null = null;
  @Input() aws: number | null = null;
  /** Apparent wind angle in degrees, negative to port. */
  @Input() awa: number | null = null;
  @Input() speedUnit = 'kn';
  @Input() depthUnit = 'm';
  @Input() shallowThreshold = 3;

  isUnavailable(quality: ChartDataQuality): boolean {
    return quality === 'stale' || quality === 'missing';
  }

  get isShallow(): boolean {
    return this.depth !== null && this.depth < this.shallowThreshold;
  }

  get awaDisplay(): string {
    if (this.awa === null) return '';
    const signed = ((((this.awa + 180) % 360) + 360) % 360) - 180; // sources send ±180 or 0..360
    const deg = Math.round(Math.abs(signed));
    return deg === 0 || deg === 180 ? `${deg}°` : deg + this.language.translate(signed < 0 ? '°P' : '°S');
  }
}
