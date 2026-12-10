import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import type { RoutePoint } from '../../../../data-access/signalk/resources/resource.models';
import { routeDistanceNm, type Route, type RouteDraft } from '../../../../state/resources/route-store.service';
import type { Waypoint } from '../../../../state/resources/waypoint-store.service';

/** Name and ordered points of a saved route. */
@Component({
  selector: 'app-route-editor',
  standalone: true,
  imports: [DecimalPipe, AppIconComponent, TranslatePipe],
  templateUrl: './route-editor.component.html',
  styleUrl: './route-editor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RouteEditorComponent {
  /** Null for a new route. */
  readonly route = input<Route | null>(null);
  readonly waypoints = input<Waypoint[]>([]);
  readonly save = output<RouteDraft>();
  readonly cancel = output<void>();

  readonly name = signal('');
  readonly points = signal<RoutePoint[]>([]);
  readonly distanceNm = computed(() => routeDistanceNm(this.points()));
  readonly canSave = computed(() => this.name().trim().length > 0 && this.points().length >= 2);
  private readonly names = computed(() => new Map(this.waypoints().map((wp) => [wp.id, wp.name])));

  constructor() {
    // Only when another route is opened: a background reload must not drop edits in progress.
    const routeId = computed(() => this.route()?.id ?? null);
    effect(() => {
      routeId();
      const route = untracked(this.route);
      this.name.set(route?.name ?? '');
      this.points.set(route?.points ?? []);
    });
  }

  pointName(point: RoutePoint, index: number): string {
    return (point.waypointId && this.names().get(point.waypointId)) || point.name || `WP ${String(index + 1).padStart(2, '0')}`;
  }

  add(wp: Waypoint): void {
    if (!wp.position) return;
    const { latitude: lat, longitude: lon } = wp.position;
    this.points.update((points) => [...points, { lat, lon, waypointId: wp.id, ...(wp.name ? { name: wp.name } : {}) }]);
  }

  remove(index: number): void {
    this.points.update((points) => points.filter((_, i) => i !== index));
  }

  move(index: number, step: 1 | -1): void {
    this.points.update((points) => {
      const next = [...points];
      const [point] = next.splice(index, 1);
      next.splice(index + step, 0, point!);
      return next;
    });
  }

  reverse(): void {
    this.points.update((points) => [...points].reverse());
  }

  submit(): void {
    if (!this.canSave()) return;
    // Waypoints may have been renamed since the route was saved.
    const points = this.points().map((point) => {
      const name = point.waypointId && this.names().get(point.waypointId);
      return name ? { ...point, name } : point;
    });
    this.save.emit({ name: this.name().trim(), points });
  }
}
