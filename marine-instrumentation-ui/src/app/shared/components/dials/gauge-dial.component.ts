import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { bandArc, dialLabel, niceStep, type DialLabel } from './dial-geometry';

export type GaugeLevel = 'ok' | 'warn' | 'danger';

export interface GaugeScale {
  min: number;
  max: number;
  warnLow?: number | undefined;
  dangerLow?: number | undefined;
  warnHigh?: number | undefined;
  dangerHigh?: number | undefined;
}

const START = -135;
const SWEEP = 270;

/** Round gauge with its limits painted on the band, the way an engine panel shows them. */
@Component({
  selector: 'app-gauge-dial',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './dial.css',
  template: `
    <svg viewBox="0 0 240 216" role="img" [attr.aria-label]="name() + ' ' + text() + ' ' + unit()">
      <path [attr.d]="band" class="band" />
      @for (zone of zones(); track zone.path) {
        <path [attr.d]="zone.path" class="zone" [class]="'zone--' + zone.level" />
      }
      @for (label of labels(); track label.angle) {
        <line x1="120" y1="10" x2="120" y2="26" class="tick tick--major" [attr.transform]="'rotate(' + label.angle + ' 120 120)'" />
        <text [attr.x]="label.x" [attr.y]="label.y" class="label">{{ label.text }}</text>
      }
      @if (pointer(); as angle) {
        <polygon points="108,3 132,3 120,31" class="pointer turn" [style.transform]="'rotate(' + angle.deg + 'deg)'" />
      }
      <text x="120" y="122" class="value" [class.is-empty]="value() === null" [attr.data-level]="level()">{{ text() }}</text>
      <text x="120" y="156" class="label">{{ unit() }}</text>
    </svg>
  `,
})
export class GaugeDialComponent {
  readonly name = input.required<string>();
  readonly value = input.required<number | null>();
  readonly text = input.required<string>();
  readonly unit = input('');
  readonly scale = input.required<GaugeScale>();
  readonly level = input<GaugeLevel>('ok');

  readonly band = bandArc(START, START + SWEEP);

  readonly labels = computed<DialLabel[]>(() => {
    const { min, max } = this.scale();
    const step = niceStep(max - min);
    const labels: DialLabel[] = [];
    for (let i = 0; min + i * step <= max + step / 1000; i++) {
      const value = min + i * step;
      // Four-digit scales (rpm) are labelled in thousands.
      labels.push(dialLabel(String(+(max >= 1000 ? value / 1000 : value).toFixed(1)), this.toAngle(value)));
    }
    return labels;
  });

  readonly zones = computed(() => {
    const { min, max, warnLow, dangerLow, warnHigh, dangerHigh } = this.scale();
    const zone = (from: number | undefined, to: number | undefined, level: GaugeLevel) =>
      from !== undefined && to !== undefined && to > from
        ? [{ level, path: bandArc(this.toAngle(from), this.toAngle(to)) }]
        : [];
    return [
      ...zone(min, dangerLow, 'danger'),
      ...zone(dangerLow ?? min, warnLow, 'warn'),
      ...zone(warnHigh, dangerHigh ?? max, 'warn'),
      ...zone(dangerHigh, max, 'danger'),
    ];
  });

  readonly pointer = computed(() => {
    const value = this.value();
    return value === null ? null : { deg: this.toAngle(value) };
  });

  private toAngle(value: number): number {
    const { min, max } = this.scale();
    return START + (Math.max(0, Math.min(1, (value - min) / (max - min))) * SWEEP);
  }
}
