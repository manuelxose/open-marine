import { ChangeDetectionStrategy, Component, computed, input, inject } from '@angular/core';
import { DIAL_CENTER, niceStep, polar } from '../../../../shared/components/dials/dial-geometry';
import { interpolatePolar, type PolarDiagram } from '../../utils/polar-parser';
import { LanguageService } from '../../../../core/services/language.service';

const RADIUS = 180;

const toPoint = (angle: number, radius: number) => {
  const p = polar(angle, radius);
  return { x: p.x - DIAL_CENTER, y: p.y - DIAL_CENTER };
};

/** Half polar: 0° (head to wind) at the top, 180° at the bottom, one curve per wind speed of the table. */
@Component({
  selector: 'app-polar-plot',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="-28 -204 260 408" role="img" [attr.aria-label]="label()">
      @for (ring of rings(); track ring.speed) {
        <path class="grid" [attr.d]="ring.path" />
        <text class="scale" x="-6" [attr.y]="-ring.radius + 4" text-anchor="end">{{ ring.speed }}</text>
      }
      @for (spoke of spokes; track spoke.angle) {
        <line class="grid" x1="0" y1="0" [attr.x2]="spoke.x" [attr.y2]="spoke.y" />
        <text class="scale" [attr.x]="spoke.tx" [attr.y]="spoke.ty + 4" text-anchor="middle">{{ spoke.angle }}</text>
      }
      @for (curve of curves(); track curve.tws) {
        <path class="curve" [attr.d]="curve.path" />
      }
      @if (current(); as path) {
        <path class="curve curve--now" [attr.d]="path" />
      }
      @if (boat(); as point) {
        <circle class="boat" [attr.cx]="point.x" [attr.cy]="point.y" r="6" />
      }
    </svg>
  `,
  styles: `
    :host { display: block; }
    svg { display: block; width: 100%; height: 100%; }
    .grid { fill: none; stroke: var(--gb-hairline); }
    .scale { font-family: var(--font-mono); font-size: 11px; fill: var(--gb-text-unit); }
    .curve { fill: none; stroke: var(--gb-text-muted); stroke-width: 1.25; }
    .curve--now { stroke: var(--gb-needle-secondary); stroke-width: 3; }
    .boat { fill: var(--gb-text-value); stroke: var(--gb-bg-canvas); stroke-width: 2; }
  `,
})
export class PolarPlotComponent {
  private readonly language = inject(LanguageService);
  readonly polar = input.required<PolarDiagram>();
  /** Knots and degrees. */
  readonly tws = input<number | null>(null);
  readonly twa = input<number | null>(null);
  readonly sow = input<number | null>(null);

  readonly spokes = [0, 30, 60, 90, 120, 150, 180].map((angle) => {
    const end = toPoint(angle, RADIUS);
    const text = toPoint(angle, RADIUS + 14);
    return { angle, x: end.x, y: end.y, tx: text.x, ty: text.y };
  });

  private readonly top = computed(() => {
    const max = Math.max(1, this.sow() ?? 0, ...this.polar().data.flat());
    const step = niceStep(max);
    return { step, max: Math.ceil(max / step) * step };
  });

  readonly rings = computed(() => {
    const { step, max } = this.top();
    return Array.from({ length: Math.round(max / step) }, (_, i) => {
      const speed = Number(((i + 1) * step).toFixed(1));
      const radius = (speed / max) * RADIUS;
      return { speed, radius, path: `M 0 ${-radius} A ${radius} ${radius} 0 0 1 0 ${radius}` };
    });
  });

  readonly curves = computed(() => this.polar().twsValues.map((tws) => ({ tws, path: this.curve(tws) })));
  readonly current = computed(() => (this.tws() === null ? null : this.curve(this.tws()!)));
  readonly boat = computed(() => {
    const twa = this.twa();
    const sow = this.sow();
    return twa === null || sow === null ? null : this.at(Math.abs(twa), sow);
  });
  readonly label = computed(
    () => this.language.translate('Polar diagram of {name}, {from} to {to} knots of wind', {
      name: this.polar().vesselName, from: this.polar().twsValues[0], to: this.polar().twsValues.at(-1),
    }),
  );

  private at(angle: number, speed: number): { x: number; y: number } {
    return toPoint(angle, (speed / this.top().max) * RADIUS);
  }

  private curve(tws: number): string {
    return this.polar()
      .twaValues.map((angle) => this.at(angle, interpolatePolar(this.polar(), tws, angle)))
      .map((p, i) => `${i ? 'L' : 'M'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
  }
}
