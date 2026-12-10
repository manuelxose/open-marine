import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouteService } from '../../services/route.service';
import { WeatherRoutingService } from '../../services/weather-routing.service';
import { PerformanceService } from '../../../performance/performance.service';
import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';
import { CommonModule } from '@angular/common';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { AisTargetListComponent } from '../../../ais/components/ais-target-list/ais-target-list.component';
import { ChartWaypointListComponent } from '../chart-waypoint-list/chart-waypoint-list.component';
import { RouteManagerComponent } from '../route-manager/route-manager.component';
import { AisTarget } from '../../../../core/models/ais.model';
import {
  ChartLeftPanelTab,
  ChartRoutesPanelVm,
  ChartWaypointListVm,
} from '../../types/chart-vm';

@Component({
  selector: 'app-left-panel',
  standalone: true,
  imports: [
    CommonModule,
    AppIconComponent,
    AisTargetListComponent,
    ChartWaypointListComponent,
    RouteManagerComponent,
    TranslatePipe,
    AppButtonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './left-panel.component.html',
  styleUrls: ['./left-panel.component.scss'],
})
export class LeftPanelComponent {
  @Input() isOpen = true;
  @Input() activeTab: ChartLeftPanelTab = 'ais';
  @Input() waypointVm: ChartWaypointListVm | null = null;
  @Input() routesVm: ChartRoutesPanelVm | null = null;
  @Input() aisTargets: AisTarget[] = [];
  @Input() selectedAisMmsi: string | null = null;
  @Input() aisSortBy: 'distance' | 'cpa' | 'name' = 'distance';

  @Output() toggleOpen = new EventEmitter<void>();
  @Output() tabChange = new EventEmitter<ChartLeftPanelTab>();
  @Output() selectAisTarget = new EventEmitter<string>();
  @Output() aisSortByChange = new EventEmitter<'distance' | 'cpa' | 'name'>();
  @Output() followTarget = new EventEmitter<string>();

  @Output() selectWaypoint = new EventEmitter<string>();
  @Output() renameWaypoint = new EventEmitter<{ id: string; name: string }>();
  @Output() deleteWaypoint = new EventEmitter<string>();
  @Output() navigateWaypoint = new EventEmitter<string>();
  @Output() clearActiveWaypoint = new EventEmitter<void>();

  @Output() exportWaypointsGpx = new EventEmitter<void>();
  @Output() exportRouteGpx = new EventEmitter<void>();

  readonly tabs: { id: ChartLeftPanelTab; label: string; icon: 'ais' | 'waypoint' | 'route' }[] = [
    { id: 'ais', label: 'AIS', icon: 'ais' },
    { id: 'waypoints', label: 'Waypoints', icon: 'waypoint' },
    { id: 'routes', label: 'Routes', icon: 'route' },
  ];

  protected readonly routeService = inject(RouteService);
  readonly routing = inject(WeatherRoutingService);
  readonly hasPolar = toSignal(inject(PerformanceService).hasPolar$, { initialValue: false });
  useCurrents = true;

  setPlanSpeed(event: Event): void {
    this.routeService.setPlan({ speedKn: Number((event.target as HTMLInputElement).value) });
  }

  /** datetime-local works in local time without a zone; empty = leave now. */
  setDeparture(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.routeService.setPlan({ departure: value ? new Date(value).toISOString() : null });
  }

  departureInput(iso: string | null): string {
    if (!iso) return '';
    const date = new Date(iso);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }

  hasUnsafeLeg(route: ChartRoutesPanelVm['routes'][number]): boolean {
    return route.legs.some((leg) => leg.encStatus === 'unsafe');
  }

  trackByRouteId(index: number, route: NonNullable<ChartRoutesPanelVm['routes']>[number]): string {
    return route.id || String(index);
  }
}
