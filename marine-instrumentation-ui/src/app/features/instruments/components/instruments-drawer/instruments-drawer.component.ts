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
  template: `
    <app-drawer [isOpen]="isOpen" [position]="position" [title]="title" (close)="close.emit()">
      <div
        class="instruments-grid"
        cdkDropList
        [cdkDropListData]="visibleWidgets"
        (cdkDropListDropped)="handleReorder($event)"
      >
        @for (widget of visibleWidgets; track trackById($index, widget)) {
          <div class="instrument-item" cdkDrag>
            <button class="drag-handle" type="button" cdkDragHandle aria-label="Reorder widget">
              <app-icon name="menu" size="16" />
            </button>
            @if (widget.type === 'compass') {
              <app-compass-widget></app-compass-widget>
            }
            @if (widget.type === 'speed') {
              <app-speedometer-widget></app-speedometer-widget>
            }
            @if (widget.type === 'depth') {
              <app-depth-gauge-widget [unit]="depthUnit"></app-depth-gauge-widget>
            }
            @if (widget.type === 'wind') {
              <app-wind-widget></app-wind-widget>
            }
            @if (widget.type === 'battery') {
              <app-battery-widget></app-battery-widget>
            }
            @if (widget.type === 'meteo') {
              <app-meteo-widget></app-meteo-widget>
            }
            <!-- Placeholder cards for instrument types without dedicated widgets -->
            @if (widget.type === 'depth-sonar') {
              <app-instrument-card label="SONAR" value="--"></app-instrument-card>
            }
            @if (widget.type === 'rudder') {
              <app-instrument-card label="RUDDER" value="--"></app-instrument-card>
            }
            @if (widget.type === 'engine') {
              <app-instrument-card label="ENGINE" value="--"></app-instrument-card>
            }
            @if (widget.type === 'tank') {
              <app-instrument-card label="TANK" value="--"></app-instrument-card>
            }
            @if (widget.type === 'gps') {
              <app-instrument-card
                label="GPS"
                [value]="data?.fixState ?? '--'"
              ></app-instrument-card>
            }
            @if (widget.type === 'clock') {
              <app-instrument-card label="UTC" [value]="utcLabel"></app-instrument-card>
            }
          </div>
        }
      </div>

      <button class="configure-btn" type="button" (click)="configure.emit()">
        <app-icon name="settings" />
        Configure Instruments
      </button>
    </app-drawer>
  `,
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
