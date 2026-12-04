import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { AppDrawerComponent } from '../../../../shared/components/app-drawer/app-drawer.component';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { DragDropModule, CdkDragDrop } from '@angular/cdk/drag-drop';
import { AppInstrumentCardComponent } from '../../../../shared/components/app-instrument-card/app-instrument-card.component';
import { CompassWidgetComponent } from '../../widgets/compass-widget/compass-widget.component';
import { SpeedometerWidgetComponent } from '../../widgets/speedometer-widget/speedometer-widget.component';
import { DepthGaugeWidgetComponent } from '../../widgets/depth-gauge-widget/depth-gauge-widget.component';
import { WindWidgetComponent } from '../../widgets/wind-widget/wind-widget.component';
import { BatteryWidgetComponent } from '../../widgets/battery-widget/battery-widget.component';
import { MeteoWidgetComponent } from '../../widgets/meteo-widget/meteo-widget.component';
import type { InstrumentWidget } from '../../instruments-facade.service';

export interface InstrumentData {
  heading?: number | null;
  sog?: number | null;
  depth?: number | null;
  aws?: number | null;
  awa?: number | null;
  tws?: number | null;
  twa?: number | null;
  voltage?: number | null;
  current?: number | null;
  fixState?: 'no-fix' | 'fix' | 'stale';
  position?: { lat: number; lon: number } | null;
}

@Component({
  selector: 'app-instruments-drawer',
  standalone: true,
  imports: [
    DragDropModule,
    AppDrawerComponent,
    AppIconComponent,
    AppInstrumentCardComponent,
    CompassWidgetComponent,
    SpeedometerWidgetComponent,
    DepthGaugeWidgetComponent,
    WindWidgetComponent,
    BatteryWidgetComponent,
    MeteoWidgetComponent,
  ],
  templateUrl: './instruments-drawer.component.html',
  styleUrls: ['./instruments-drawer.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstrumentsDrawerComponent {
  @Input() isOpen = false;
  @Input() position: 'left' | 'right' | 'bottom' = 'right';
  @Input() title = 'Instruments';
  @Input() widgets: InstrumentWidget[] = [];
  @Input() data: InstrumentData | null = null;
  @Input() speedUnit: 'kn' | 'm/s' | 'km/h' = 'kn';
  @Input() depthUnit: 'm' | 'ft' = 'm';
  @Input() shallowThreshold = 3;

  @Output() close = new EventEmitter<void>();
  @Output() configure = new EventEmitter<void>();
  @Output() reorder = new EventEmitter<{ previousIndex: number; currentIndex: number }>();

  get visibleWidgets(): InstrumentWidget[] {
    return this.widgets.filter((widget) => widget.visible);
  }

  get utcLabel(): string {
    return new Date().toISOString().slice(11, 19);
  }

  trackById(_index: number, widget: InstrumentWidget): string {
    return widget.id;
  }

  handleReorder(event: CdkDragDrop<InstrumentWidget[]>): void {
    this.reorder.emit({
      previousIndex: event.previousIndex,
      currentIndex: event.currentIndex,
    });
  }
}
