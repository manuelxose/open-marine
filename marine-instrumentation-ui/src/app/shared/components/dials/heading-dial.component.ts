import { ChangeDetectionStrategy, Component, computed, effect, input, signal, untracked } from '@angular/core';
import { initNeedleState, updateNeedleAngle } from '../../utils/needle-rotation.utils';
import { CIRCLE_TICKS, dialLabel } from './dial-geometry';

const CARDINALS: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };

/** Compass card that turns under a fixed lubber mark, so the bearing shown is always at the top. */
@Component({
  selector: 'app-heading-dial',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './dial.css',
  template: `
    <svg viewBox="0 0 240 240" role="img" [attr.aria-label]="ariaLabel()">
      <circle cx="120" cy="120" r="104" class="band" />
      <g class="turn" [style.transform]="'rotate(' + -card() + 'deg)'">
        @for (tick of ticks; track tick.angle) {
          <line x1="120" [attr.y1]="tick.major ? 10 : 18" x2="120" y2="26" class="tick" [class.tick--major]="tick.major"
            [attr.transform]="'rotate(' + tick.angle + ' 120 120)'" />
        }
        @for (label of labels; track label.angle) {
          <text [attr.x]="label.x" [attr.y]="label.y" class="label" [class.label--strong]="label.angle % 90 === 0"
            [attr.transform]="'rotate(' + label.angle + ' ' + label.x + ' ' + label.y + ')'">{{ label.text }}</text>
        }
        @if (bugDeg() !== null && bearingDeg() !== null) {
          <polygon points="109,5 131,5 120,29" class="pointer--hollow" [attr.transform]="'rotate(' + bugDeg() + ' 120 120)'" />
        }
      </g>
      <polygon points="108,3 132,3 120,31" class="pointer" />
      <text x="120" y="118" class="value" [class.is-empty]="bearingDeg() === null">{{ text() }}</text>
      <text x="120" y="150" class="label">{{ bearingDeg() === null ? '' : unit() }}</text>
    </svg>
  `,
})
export class HeadingDialComponent {
  readonly name = input.required<string>();
  readonly bearingDeg = input.required<number | null>();
  readonly unit = input('°T');
  /** A second bearing on the same card (course on a heading dial, target on an autopilot). */
  readonly bugDeg = input<number | null>(null);

  readonly ticks = CIRCLE_TICKS;
  readonly labels = CIRCLE_TICKS.filter((tick) => tick.major).map(({ angle }) =>
    dialLabel(CARDINALS[angle] ?? String(angle), angle),
  );

  // Cumulative, so 359 to 0 turns one degree and not a full circle back.
  private rotation = initNeedleState(0);
  readonly card = signal(0);

  readonly text = computed(() => {
    const deg = this.bearingDeg();
    return deg === null ? '---' : String(((Math.round(deg) % 360) + 360) % 360).padStart(3, '0');
  });
  readonly ariaLabel = computed(() => `${this.name()} ${this.text()}${this.bearingDeg() === null ? '' : this.unit()}`);

  constructor() {
    effect(() => {
      const deg = this.bearingDeg();
      if (deg === null) return;
      this.rotation = updateNeedleAngle(this.rotation, deg);
      untracked(() => this.card.set(this.rotation.visualAngle));
    });
  }
}
