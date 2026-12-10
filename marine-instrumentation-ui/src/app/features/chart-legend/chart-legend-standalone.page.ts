import { Component, ChangeDetectionStrategy } from '@angular/core';
import { ChartLegendComponent } from './chart-legend.component';

@Component({
  selector: 'app-chart-legend-standalone',
  standalone: true,
  imports: [ChartLegendComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-chart-legend [embedded]="true" />`,
  styles: ':host, app-chart-legend { display: block; height: 100%; }',
})
export class ChartLegendStandalonePage {}
