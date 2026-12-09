import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PerformanceService } from './performance.service';
import { AppToastService } from '../../shared/components/app-toast/app-toast.service';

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
  private readonly toast = inject(AppToastService);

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

    this.perfService.importFile(file).catch((err: unknown) => {
      const reason = err instanceof Error ? err.message : String(err);
      this.toast.show({ message: `Could not read ${file.name}: ${reason}`, type: 'error' });
    });
    input.value = ''; // let the same file be picked again after fixing it
  }

  clearPolar(): void {
    this.perfService.clearPolar();
  }
}
