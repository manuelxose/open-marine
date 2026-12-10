import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PerformanceService, type PerformanceState } from './performance.service';
import { PolarPlotComponent } from './components/polar-plot/polar-plot.component';
import { AppToastService } from '../../shared/components/app-toast/app-toast.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { LanguageService } from '../../core/services/language.service';

interface PerformanceCell {
  label: string;
  unit: string;
  value: number | null;
  digits: string;
  note?: string | null;
}

@Component({
  selector: 'app-performance-page',
  standalone: true,
  imports: [CommonModule, PolarPlotComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './performance.page.html',
  styleUrl: './performance.page.scss',
})
export class PerformancePage {
  private readonly language = inject(LanguageService);
  private readonly perfService = inject(PerformanceService);
  private readonly toast = inject(AppToastService);

  readonly perf$ = this.perfService.performance$;
  readonly polar$ = this.perfService.polar$;

  cells(p: PerformanceState): PerformanceCell[] {
    const live: PerformanceCell[] = [
      { label: 'Speed through water', unit: 'kn', value: p.sow, digits: '1.1-1' },
      { label: 'True wind speed', unit: 'kn', value: p.tws, digits: '1.1-1' },
      { label: 'True wind angle', unit: p.twa === null ? '°' : p.twa < 0 ? '°P' : '°S', value: p.twa === null ? null : Math.abs(p.twa), digits: '1.0-0' },
      {
        label: 'VMG to wind',
        unit: p.currentVmg === null ? 'kn' : p.currentVmg < 0 ? 'kn down' : 'kn up',
        value: p.currentVmg === null ? null : Math.abs(p.currentVmg),
        digits: '1.1-1',
      },
    ];
    if (!p.hasPolar) return live;
    return [
      { label: 'Polar speed ratio', unit: '%', value: p.polarRatio, digits: '1.0-0' },
      { label: 'Target speed', unit: 'kn', value: p.polarTarget, digits: '1.1-1' },
      { label: 'Best wind angle', unit: '°', value: p.targetTwa, digits: '1.0-0', note: p.recommendation },
      ...live,
      { label: 'Best VMG upwind', unit: 'kn', value: p.vmgUpwind, digits: '1.1-1' },
      { label: 'Best VMG downwind', unit: 'kn', value: p.vmgDownwind, digits: '1.1-1' },
    ];
  }

  onPolarFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.perfService.importFile(file).catch((err: unknown) => {
      const reason = err instanceof Error ? err.message : String(err);
      this.toast.show({ message: this.language.translate('Could not read {file}: {reason}', { file: file.name, reason: this.language.translate(reason) }), type: 'error' });
    });
    input.value = ''; // let the same file be picked again after fixing it
  }

  clearPolar(): void {
    this.perfService.clearPolar();
  }
}
