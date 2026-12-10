import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PATHS } from '@omi/marine-data-contract';
import { ResourcesFacadeService } from './resources-facade.service';
import {
  WaypointFormComponent,
  WaypointFormValue,
} from './components/waypoint-form/waypoint-form.component';
import { GpxImportComponent } from './components/gpx-import/gpx-import.component';
import { RouteEditorComponent } from './components/route-editor/route-editor.component';
import { ActiveCourseComponent } from './components/active-course/active-course.component';
import { GpxParseResult } from './utils/gpx-parser';
import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import { Waypoint } from '../../state/resources/waypoint-store.service';
import { Route, RouteDraft } from '../../state/resources/route-store.service';
import { Track } from '../../state/resources/track-store.service';

type ViewMode =
  'list' | 'create-waypoint' | 'edit-waypoint' | 'create-route' | 'edit-route' | 'import';
type Tab = 'waypoints' | 'routes' | 'tracks';

@Component({
  selector: 'app-resources-page',
  standalone: true,
  imports: [
    CommonModule,
    WaypointFormComponent,
    GpxImportComponent,
    RouteEditorComponent,
    ActiveCourseComponent,
    AppIconComponent,
    TranslatePipe,
  ],
  templateUrl: './resources.page.html',
  styleUrl: './resources.page.scss',
})
export class ResourcesPage {
  facade = inject(ResourcesFacadeService);
  private readonly datapoints = inject(DatapointStoreService);

  readonly tabs: Tab[] = ['waypoints', 'routes', 'tracks'];
  readonly guideTopics = ['waypoint', 'route', 'track', 'navigate'];
  readonly formTitles: Record<Exclude<ViewMode, 'list'>, string> = {
    'create-waypoint': 'resources.new_waypoint',
    'edit-waypoint': 'resources.edit_waypoint',
    'create-route': 'resources.new_route',
    'edit-route': 'resources.edit_route',
    import: 'resources.import_gpx',
  };

  activeTab: Tab = 'waypoints';
  viewMode: ViewMode = 'list';

  trackName = '';
  showGuide = false;

  editingWaypointId: string | null = null;
  editingWaypointFormValue: Partial<WaypointFormValue> | null = null;

  editingRoute: Route | null = null;

  constructor() {
    this.facade.refresh();
    try {
      this.showGuide = !localStorage.getItem('omi-nav-guide-dismissed');
    } catch {
      /* SSR safe */
    }
  }

  dismissGuide() {
    this.showGuide = false;
    try {
      localStorage.setItem('omi-nav-guide-dismissed', '1');
    } catch {
      /* SSR safe */
    }
  }

  startCreateWaypoint() {
    this.editingWaypointId = null;
    // Start from the vessel, not from 0°, 0°.
    const position = this.datapoints.get<{ latitude: number; longitude: number }>(PATHS.navigation.position)?.value;
    this.editingWaypointFormValue = position
      ? { lat: Number(position.latitude.toFixed(6)), lon: Number(position.longitude.toFixed(6)) }
      : null;
    this.viewMode = 'create-waypoint';
  }

  startEditWaypoint(id: string, waypoints: Waypoint[]) {
    const wp = waypoints.find((w) => w.id === id);
    if (!wp?.position) {
      return;
    }
    this.editingWaypointId = id;
    this.editingWaypointFormValue = {
      name: wp.name || '',
      description: wp.description || '',
      lat: wp.position.latitude,
      lon: wp.position.longitude,
      icon: wp.feature?.properties?.icon ?? 'crosshair',
      color: '#000000',
    };
    this.viewMode = 'edit-waypoint';
  }

  handleSaveWaypoint(value: WaypointFormValue) {
    if (this.viewMode === 'create-waypoint') {
      this.facade.createWaypoint(value);
    } else if (this.viewMode === 'edit-waypoint' && this.editingWaypointId) {
      this.facade.updateWaypoint(this.editingWaypointId, value);
    }
    this.viewMode = 'list';
  }

  // Routes
  startCreateRoute() {
    this.editingRoute = null;
    this.viewMode = 'create-route';
  }

  startEditRoute(route: Route) {
    this.editingRoute = route;
    this.viewMode = 'edit-route';
  }

  saveRoute(draft: RouteDraft) {
    if (this.editingRoute) {
      this.facade.updateRoute(this.editingRoute.id, draft);
    } else {
      this.facade.createRoute(draft);
    }
    this.viewMode = 'list';
  }

  formatPosition(wp: Waypoint): string {
    return wp.position ? `${wp.position.latitude.toFixed(4)}, ${wp.position.longitude.toFixed(4)}` : '';
  }

  handleImport(data: GpxParseResult) {
    this.facade.importGpx(data);
    this.viewMode = 'list';
  }

  saveTrack() {
    if (!this.trackName.trim()) return;
    this.facade.saveTrack(this.trackName.trim());
    this.trackName = '';
  }

  onTrackNameInput(event: Event) {
    const value = (event.target as HTMLInputElement | null)?.value ?? '';
    this.trackName = value;
  }

  trackPointCount(track: Track): number {
    const geometry = (
      track.feature as { geometry?: { type?: string; coordinates?: unknown } } | undefined
    )?.geometry;
    if (!geometry) return 0;
    if (geometry.type === 'LineString' && Array.isArray(geometry.coordinates)) {
      return geometry.coordinates.length;
    }
    if (geometry.type === 'MultiLineString' && Array.isArray(geometry.coordinates)) {
      return geometry.coordinates.reduce(
        (sum, line) => sum + (Array.isArray(line) ? line.length : 0),
        0,
      );
    }
    return 0;
  }
}
