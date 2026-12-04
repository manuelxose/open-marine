import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PerformanceService } from './performance.service';
import { parsePolarCSV } from './utils/polar-parser';

@Component({
  selector: 'app-performance-page',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './performance.page.html',
  styleUrl: './performance.page.scss',
})
export class PerformancePage {
  private readonly perfService = inject(PerformanceService);

  readonly perf$ = this.perfService.performance$;
  readonly polar$ = this.perfService.polar$;

  ratioLevel(ratio: number | null): string {
    if (ratio === null) return 'ok';
    if (ratio >= 95) return 'good';
    if (ratio >= 70) return 'ok';
    return 'low';
  }

  onPolarFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const content = reader.result as string;
        const polar = parsePolarCSV(content, file.name.replace(/\.[^.]+$/, ''));
        this.perfService.setPolar(polar);
      } catch (err) {
        console.error('[Performance] Failed to parse polar file:', err);
      }
    };
    reader.readAsText(file);
  }

  clearPolar(): void {
    this.perfService.clearPolar();
  }
}
