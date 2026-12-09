import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { InstrumentWidgetComponent } from '../../../instruments/components/instrument-widget/instrument-widget.component';
import { InstrumentContainerComponent } from '../../../instruments/widgets/instrument-container/instrument-container.component';
import { CompassWidgetComponent } from '../../../instruments/widgets/compass-widget/compass-widget.component';
import { SpeedometerWidgetComponent } from '../../../instruments/widgets/speedometer-widget/speedometer-widget.component';
import { DepthWidgetComponent } from '../../../instruments/widgets/depth-widget/depth-widget.component';
import { WindWidgetComponent } from '../../../instruments/widgets/wind-widget/wind-widget.component';
import { RudderWidgetComponent } from '../../../instruments/widgets/rudder-widget/rudder-widget.component';
import { EngineRpmWidgetComponent } from '../../../instruments/widgets/engine-rpm-widget/engine-rpm-widget.component';
import { TankWidgetComponent } from '../../../instruments/widgets/tank-widget/tank-widget.component';
import { BatteryWidgetComponent } from '../../../instruments/widgets/battery-widget/battery-widget.component';
import { CogInstrumentComponent } from '../../../instruments/widgets/cog-instrument/cog-instrument.component';
import { AutopilotCompassComponent } from '../../../autopilot/components/autopilot-compass/autopilot-compass.component';
import type { InstrumentDefinition } from '../../../instruments/data/instrument-catalog';
import { getVisualWidgetType } from '../../../instruments/data/visual-widget-map';

/**
 * Renders a single catalog instrument as a card. The single renderer for both
 * the Instruments page and the Dashboard, so the two surfaces stay identical.
 * Instruments with a gauge open in visual mode (the gauge already shows the
 * value); the rest show the numeric readout.
 */
@Component({
  selector: 'app-dashboard-instrument-tile',
  standalone: true,
  imports: [
    InstrumentWidgetComponent,
    InstrumentContainerComponent,
    CompassWidgetComponent,
    SpeedometerWidgetComponent,
    DepthWidgetComponent,
    WindWidgetComponent,
    RudderWidgetComponent,
    EngineRpmWidgetComponent,
    TankWidgetComponent,
    BatteryWidgetComponent,
    CogInstrumentComponent,
    AutopilotCompassComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (instrument) {
      <app-instrument-container
        [title]="instrument.label"
        [instrumentId]="instrument.id"
        [size]="size"
        [defaultView]="visualType ? 'visual' : 'numeric'"
        [hasVisual]="!!visualType"
        [attr.data-category]="instrument.category"
      >
        <omi-instrument-widget numeric [config]="instrument" [compact]="true" />

        @switch (visualType) {
          @case ('compass') { <app-compass-widget visual /> }
          @case ('speedometer') { <app-speedometer-widget visual /> }
          @case ('depth') { <app-depth-widget visual /> }
          @case ('wind') { <app-wind-widget visual /> }
          @case ('rudder') { <app-rudder-widget visual /> }
          @case ('engine-rpm') { <app-engine-rpm-widget visual /> }
          @case ('tank') { <app-tank-widget visual /> }
          @case ('battery') { <app-battery-widget visual /> }
          @case ('cog') { <app-cog-instrument visual /> }
          @case ('autopilot-compass') { <app-autopilot-compass visual /> }
        }
      </app-instrument-container>
    }
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
      height: 100%;
    }
  `],
})
export class InstrumentTileComponent {
  @Input({ required: true }) instrument!: InstrumentDefinition;
  @Input() size: 'sm' | 'md' | 'lg' = 'md';

  get visualType() {
    return this.instrument ? getVisualWidgetType(this.instrument.id) : null;
  }
}
