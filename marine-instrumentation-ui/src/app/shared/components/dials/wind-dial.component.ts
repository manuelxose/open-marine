import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CIRCLE_TICKS, bandArc, dialLabel } from './dial-geometry';

/** Wind angle off the bow: the hull points up, the sectors mark close-hauled angles on each side. */
@Component({
  selector: 'app-wind-dial',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './dial.css',
  template: `
    <svg viewBox="0 0 240 240" role="img" [attr.aria-label]="name() + ' ' + value() + unit()">
      <circle cx="120" cy="120" r="104" class="band" />
      <path [attr.d]="portSector" class="zone zone--danger" />
      <path [attr.d]="starboardSector" class="zone zone--good" />
      @for (tick of ticks; track tick.angle) {
        <line x1="120" [attr.y1]="tick.major ? 10 : 18" x2="120" y2="26" class="tick" [class.tick--major]="tick.major"
          [attr.transform]="'rotate(' + tick.angle + ' 120 120)'" />
      }
      @for (label of labels; track label.angle) {
        <text [attr.x]="label.x" [attr.y]="label.y" class="label">{{ label.text }}</text>
      }
      <path transform="translate(120 120)" d="M0,-58 C30,-32 40,10 26,54 L-26,54 C-40,10 -30,-32 0,-58 Z" class="hull" />
      <text x="120" y="98" class="label">{{ name() }}</text>
      <text x="120" y="124" class="value value--hull" [class.is-empty]="unit() === ''">{{ value() }}</text>
      <text x="120" y="148" class="label">{{ unit() }}</text>
      @if (secondaryDeg() !== null) {
        <polygon points="109,5 131,5 120,29" class="pointer--hollow" [attr.transform]="'rotate(' + secondaryDeg() + ' 120 120)'" />
      }
      @if (angleDeg() !== null) {
        <polygon points="108,3 132,3 120,31" class="pointer" [attr.transform]="'rotate(' + angleDeg() + ' 120 120)'" />
      }
    </svg>
  `,
})
export class WindDialComponent {
  /** Short name drawn in the hull, e.g. "AWA". */
  readonly name = input.required<string>();
  readonly value = input.required<string>();
  readonly unit = input('');
  readonly angleDeg = input<number | null>(null);
  /** The other wind (true on an apparent dial and vice versa), drawn hollow. */
  readonly secondaryDeg = input<number | null>(null);

  readonly ticks = CIRCLE_TICKS;
  readonly labels = CIRCLE_TICKS.filter((tick) => tick.major).map(({ angle }) =>
    dialLabel(String(angle > 180 ? 360 - angle : angle), angle),
  );
  readonly portSector = bandArc(-60, -20);
  readonly starboardSector = bandArc(20, 60);
}
