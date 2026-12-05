import { Component, ChangeDetectionStrategy, EventEmitter, Input, Output } from '@angular/core';

import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-map-controls',
  standalone: true,
  imports: [AppIconComponent, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './map-controls.component.html',
  styleUrl: './map-controls.component.scss',
})
export class MapControlsComponent {
  @Input() orientation: 'north-up' | 'course-up' = 'north-up';
  @Input() canCenter = false;
  @Input() autoCenter = false;
  @Input() anchorWatchActive = false;
  @Input() showOpenSeaMap = false;
  @Input() showAisTracks = true;
  @Input() measureActive = false;
  @Input() addWaypointModeActive = false;
  @Input() hasActiveWaypoint = false;
  @Input() panelOpen = false;
  @Input() settingsPanelOpen = false;
  @Input() environmentPanelActive = false;
  @Input() mapSourceId = 'osm-raster';

  @Output() zoomIn = new EventEmitter<void>();
  @Output() togglePanel = new EventEmitter<void>();
  @Output() zoomOut = new EventEmitter<void>();
  @Output() centerOnVessel = new EventEmitter<void>();
  @Output() toggleOrientation = new EventEmitter<void>();
  @Output() addWaypoint = new EventEmitter<void>();
  @Output() toggleBaseLayer = new EventEmitter<void>();
  @Output() toggleAnchorWatch = new EventEmitter<void>();
  @Output() toggleOpenSeaMap = new EventEmitter<void>();
  @Output() toggleAisTracks = new EventEmitter<void>();
  @Output() toggleMeasure = new EventEmitter<void>();
  @Output() deleteActiveWaypoint = new EventEmitter<void>();
  @Output() toggleSettingsPanel = new EventEmitter<void>();
  @Output() openEnvironmentPanel = new EventEmitter<void>();

  get layerButtonLabel(): string {
    return `Next base map · Current: ${this.mapSourceId}`;
  }

  get layerButtonAriaLabel(): string {
    return 'Switch to next available base map';
  }

  get layerModeBadge(): string {
    const badges: Record<string, string> = {
      'osm-raster': 'OSM',
      satellite: 'SAT',
      nautical: 'SEA',
      gebco: 'GBC',
      'noaa-wms': 'NOA',
      'ihm-enc-wms': 'IHM',
      'emodnet-bathymetry': 'EMO',
      'ria-vigo-bathymetry': 'RIA',
    };
    return badges[this.mapSourceId] ?? 'MAP';
  }
}
