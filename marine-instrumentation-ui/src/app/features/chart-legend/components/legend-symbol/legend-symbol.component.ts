import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import type { LegendSymbol } from '../../chart-legend-data';

@Component({
  selector: 'app-legend-symbol',
  standalone: true,
  imports: [AppIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './legend-symbol.component.html',
  styles: [
    `
      .symbol-container {
        width: 44px;
        height: 44px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        border-radius: var(--radius-sm, 4px);
        background: color-mix(in srgb, var(--gb-text-value) 5%, transparent);
        border: 1px solid color-mix(in srgb, var(--gb-text-value) 8%, transparent);
      }

      .color-swatch {
        width: 28px;
        height: 28px;
        border-radius: 4px;
        border: 2px solid;
      }

      .text-badge {
        font-family: var(--font-mono, 'Share Tech Mono', monospace);
        font-size: 0.85rem;
        font-weight: bold;
        padding: 2px 5px;
        border-radius: 3px;
        letter-spacing: 0.04em;
        white-space: nowrap;
      }

      .symbol-svg {
        display: block;
      }

      .symbol-icon {
        opacity: 0.85;
      }
    `,
  ],
})
export class LegendSymbolComponent {
  @Input({ required: true }) symbol!: LegendSymbol;

  hasCircleParts(): boolean {
    return this.symbol.type === 'composite' && this.symbol.parts.some((p) => p.shape === 'circle');
  }

  hasStripeParts(): boolean {
    return (
      this.symbol.type === 'composite' &&
      this.symbol.parts.some((p) => ['stripe', 'band', 'top-half', 'bottom-half'].includes(p.shape))
    );
  }

  getCircleRadius(index: number): number {
    const radii = [16, 11, 6];
    return radii[index] ?? 6;
  }
}
