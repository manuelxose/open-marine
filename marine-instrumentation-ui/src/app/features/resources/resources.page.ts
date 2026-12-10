import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ResourcesFacadeService } from './resources-facade.service';
import {
  WaypointFormComponent,
  WaypointFormValue,
} from './components/waypoint-form/waypoint-form.component';
import { GpxImportComponent } from './components/gpx-import/gpx-import.component';
import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Waypoint } from '../../state/resources/waypoint-store.service';
import { Route } from '../../state/resources/route-store.service';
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
    AppIconComponent,
    TranslatePipe,
  ],
  templateUrl: './resources.page.html',
  styleUrl: './resources.page.scss',
})
export class ResourcesPage {
  facade = inject(ResourcesFacadeService);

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

  editingRouteId: string | null = null;
  editingRouteName = '';
  selectedRouteWaypoints: Array<{ id: string; lat: number; lon: number }> = [];

  constructor() {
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
    this.editingWaypointFormValue = null;
    this.viewMode = 'create-waypoint';
  }

  startEditWaypoint(id: string, waypoints: Waypoint[]) {
    const wp = waypoints.find((w) => w.id === id);
    const position = this.getWaypointPosition(wp);
    if (!position) {
      return;
    }
    if (wp) {
      this.editingWaypointId = id;
      this.editingWaypointFormValue = {
        name: wp.name || '',
        description: wp.description || '',
        lat: position.latitude,
        lon: position.longitude,
        icon: 'crosshair',
        color: '#000000',
      };
      this.viewMode = 'edit-waypoint';
    }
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
    this.editingRouteId = null;
    this.editingRouteName = '';
    this.selectedRouteWaypoints = [];
    this.viewMode = 'create-route';
  }

  startEditRoute(route: Route) {
    this.editingRouteId = route.id;
    this.editingRouteName = route.name || '';
    const coords = this.extractRouteCoords(route);
    this.selectedRouteWaypoints = coords.map((c, i) => ({
      id: `coord-${i}`,
      lat: c[1],
      lon: c[0],
    }));
    this.viewMode = 'edit-route';
  }

  toggleRouteWaypoint(wp: Waypoint) {
    const pos = this.getWaypointPosition(wp);
    if (!pos) return;
    const idx = this.selectedRouteWaypoints.findIndex((s) => s.id === wp.id);
    if (idx >= 0) {
      this.selectedRouteWaypoints = this.selectedRouteWaypoints.filter((s) => s.id !== wp.id);
    } else {
      this.selectedRouteWaypoints = [
        ...this.selectedRouteWaypoints,
        { id: wp.id, lat: pos.latitude, lon: pos.longitude },
      ];
    }
  }

  isWaypointSelected(id: string): boolean {
    return this.selectedRouteWaypoints.some((s) => s.id === id);
  }

  canSaveRoute(): boolean {
    return this.editingRouteName.trim().length > 0 && this.selectedRouteWaypoints.length >= 2;
  }

  saveRoute() {
    if (!this.canSaveRoute()) return;
    const waypoints = this.selectedRouteWaypoints.map((w) => ({ lat: w.lat, lon: w.lon }));
    if (this.viewMode === 'create-route') {
      this.facade.createRoute(this.editingRouteName.trim(), waypoints);
    } else if (this.viewMode === 'edit-route' && this.editingRouteId) {
      this.facade.updateRoute(this.editingRouteId, this.editingRouteName.trim(), waypoints);
    }
    this.viewMode = 'list';
  }

  onRouteNameInput(event: Event) {
    this.editingRouteName = (event.target as HTMLInputElement | null)?.value ?? '';
  }

  routeWaypointCount(route: Route): number {
    const coords = this.extractRouteCoords(route);
    return coords.length;
  }

  formatPosition(wp: Waypoint): string {
    const pos = this.getWaypointPosition(wp);
    if (!pos) return '';
    return `${pos.latitude.toFixed(4)}, ${pos.longitude.toFixed(4)}`;
  }

  handleImport(data: any) {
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

  private extractRouteCoords(route: Route): [number, number][] {
    const feature = route.feature as
      { geometry?: { type?: string; coordinates?: unknown } } | undefined;
    const geometry = feature?.geometry;
    if (!geometry || geometry.type !== 'LineString' || !Array.isArray(geometry.coordinates))
      return [];
    return geometry.coordinates.filter((c: unknown) => Array.isArray(c) && c.length >= 2) as [
      number,
      number,
    ][];
  }

  private getWaypointPosition(wp?: Waypoint): { latitude: number; longitude: number } | null {
    if (!wp) {
      return null;
    }
    if (
      wp.position &&
      Number.isFinite(wp.position.latitude) &&
      Number.isFinite(wp.position.longitude)
    ) {
      return wp.position;
    }
    const feature = wp.feature as
      { geometry?: { type?: string; coordinates?: unknown } } | undefined;
    const geometry = feature?.geometry;
    if (!geometry || geometry.type !== 'Point' || !Array.isArray(geometry.coordinates)) {
      return null;
    }
    const coords = geometry.coordinates as number[];
    if (coords.length < 2) return null;
    const longitude = coords[0];
    const latitude = coords[1];
    if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return null;
    }
    return { latitude, longitude };
  }
}
