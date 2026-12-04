import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';
import type { PublishedAutopilotState } from '@omi/marine-data-contract';
import {
  initNeedleState,
  normalizeAngle,
  updateNeedleAngle,
  type NeedleRotationState,
} from '../../../../shared/utils/needle-rotation.utils';

/** Autopilot operating mode/state (mirrors `AutopilotState` from the store). */
export type AutopilotWidgetMode = PublishedAutopilotState;

export type AutopilotDataQuality = 'good' | 'stale' | 'missing';

interface Tick {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  major: boolean;
}
interface Cardinal {
  x: number;
  y: number;
  label: string;
}

const MODE_LABEL: Record<AutopilotWidgetMode, string> = {
  standby: 'STANDBY',
  auto: 'AUTO',
  wind: 'WIND',
  route: 'TRACK',
  fault: 'FAULT',
  calibration: 'CAL',
};

/**
 * Reusable marine autopilot heading dial (Raymarine / B&G glass-bridge style).
 *
 * Pure presentational, input-driven instrument: it owns NO data wiring so it can
 * be dropped on the autopilot page, the dashboard or the instruments page. All
 * angles are supplied in **degrees**. Heading/target rotation use the shared
 * cumulative needle-rotation engine so there is never a 359°→0° jump. Token-only
 * styling; responsive SVG (scales with `size`, no distortion).
 */
@Component({
  selector: 'app-autopilot-compass-widget',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './autopilot-compass-widget.component.html',
  styleUrl: './autopilot-compass-widget.component.scss',
})
export class AutopilotCompassWidgetComponent {
  // --- Inputs (all angles in degrees) ---
  readonly headingDeg = input<number | null>(null);
  readonly targetDeg = input<number | null>(null);
  readonly rudderDeg = input<number | null>(null);
  readonly mode = input<AutopilotWidgetMode>('standby');
  readonly quality = input<AutopilotDataQuality>('good');
  readonly unit = input<string>('T');
  readonly showRudder = input<boolean>(true);
  /** Max rudder deflection used to scale the bar (degrees). */
  readonly rudderRange = input<number>(45);

  // --- Geometry (fixed viewBox; SVG scales responsively via CSS) ---
  readonly SIZE = 220;
  readonly CX = this.SIZE / 2;
  readonly CY = this.SIZE / 2;
  readonly R = this.SIZE / 2 - 4;

  readonly ticks: Tick[] = Array.from({ length: 36 }, (_, i) => {
    const deg = i * 10;
    const major = deg % 30 === 0;
    const outer = this.polar(deg, this.R - 3);
    const inner = this.polar(deg, this.R - (major ? 14 : 9));
    return { x1: outer.x, y1: outer.y, x2: inner.x, y2: inner.y, major };
  });
  readonly cardinals: Cardinal[] = [
    { deg: 0, label: 'N' },
    { deg: 90, label: 'E' },
    { deg: 180, label: 'S' },
    { deg: 270, label: 'W' },
  ].map((c) => {
    const p = this.polar(c.deg, this.R - 26);
    return { x: p.x, y: p.y, label: c.label };
  });

  readonly needlePoints = `${this.CX},${this.CY - (this.R - 18)} ${this.CX - 8},${this.CY} ${this.CX + 8},${this.CY}`;
  readonly needleTailPoints = `${this.CX},${this.CY + (this.R - 40)} ${this.CX - 6},${this.CY} ${this.CX + 6},${this.CY}`;
  readonly bugPoints = `${this.CX},${this.CY - (this.R - 12)} ${this.CX - 7},${this.CY - (this.R + 2)} ${this.CX + 7},${this.CY - (this.R + 2)}`;
  readonly lubberPoints = `${this.CX},${this.CY - (this.R + 1)} ${this.CX - 5},${this.CY - (this.R - 8)} ${this.CX + 5},${this.CY - (this.R - 8)}`;

  // --- Smooth cumulative rotation (no 359°→0° jump) ---
  private headingRot: NeedleRotationState = initNeedleState(0);
  private targetRot: NeedleRotationState = initNeedleState(0);
  readonly headingVisual = signal(0);
  readonly targetVisual = signal(0);

  constructor() {
    effect(() => {
      const h = this.headingDeg();
      if (h === null || h === undefined) {
        return;
      }
      this.headingRot = updateNeedleAngle(this.headingRot, h);
      this.headingVisual.set(this.headingRot.visualAngle);
    });
    effect(() => {
      const t = this.targetDeg();
      if (t === null || t === undefined) {
        return;
      }
      this.targetRot = updateNeedleAngle(this.targetRot, t);
      this.targetVisual.set(this.targetRot.visualAngle);
    });
  }

  readonly headingLabel = computed(() => {
    const d = this.headingDeg();
    if (d === null || d === undefined || this.quality() === 'missing') {
      return '---';
    }
    return String(Math.round(normalizeAngle(d)) % 360).padStart(3, '0');
  });
  readonly targetLabel = computed(() => {
    const d = this.targetDeg();
    return d === null || d === undefined
      ? '--'
      : String(Math.round(normalizeAngle(d)) % 360).padStart(3, '0');
  });
  readonly modeLabel = computed(() => MODE_LABEL[this.mode()] ?? this.mode().toUpperCase());

  // Target bug only meaningful in heading-derived modes with a known target.
  readonly showTargetBug = computed(() => {
    const m = this.mode();
    return (m === 'auto' || m === 'route') && this.targetDeg() != null;
  });

  readonly rudderText = computed(() => {
    const d = this.rudderDeg();
    return d === null || d === undefined ? '--' : String(Math.round(d));
  });

  readonly rudderFillLeft = computed(() => {
    const pct = (this.clampRudder(this.rudderDeg() ?? 0) / this.rudderRange()) * 50;
    return 50 + Math.min(0, pct);
  });
  readonly rudderFillWidth = computed(() =>
    Math.abs((this.clampRudder(this.rudderDeg() ?? 0) / this.rudderRange()) * 50),
  );

  readonly ariaLabel = computed(() => {
    const parts = [`Autopilot ${this.modeLabel()}`, `heading ${this.headingLabel()} degrees`];
    if (this.showTargetBug()) {
      parts.push(`target ${this.targetLabel()} degrees`);
    }
    const r = this.rudderDeg();
    if (r !== null && r !== undefined) {
      parts.push(`rudder ${Math.round(r)} degrees`);
    }
    return parts.join(', ');
  });

  trackIdx(index: number): number {
    return index;
  }

  private polar(deg: number, radius: number): { x: number; y: number } {
    const rad = ((deg - 90) * Math.PI) / 180;
    return { x: this.CX + radius * Math.cos(rad), y: this.CY + radius * Math.sin(rad) };
  }

  private clampRudder(deg: number): number {
    const range = this.rudderRange();
    return Math.max(-range, Math.min(range, deg));
  }
}
