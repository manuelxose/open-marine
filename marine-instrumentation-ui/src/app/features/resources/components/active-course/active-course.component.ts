import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { ResourcesFacadeService } from '../../resources-facade.service';

/** Where the vessel is being sent, as Signal K has it: skip route points or stop. Nothing when there is no course. */
@Component({
  selector: 'app-active-course',
  standalone: true,
  imports: [AppIconComponent, TranslatePipe],
  template: `
    @if (vm(); as course) {
      <section [attr.aria-label]="'resources.course.title' | translate">
        <p role="status">
          <span>{{ 'resources.course.title' | translate }}</span>
          <strong>{{ course.name }}</strong>
          @if (course.route; as route) {
            <span class="mfd-row__meta">{{ route.name }} {{ route.pointIndex + 1 }}/{{ route.pointTotal }}</span>
          }
        </p>
        @if (course.route; as route) {
          <button class="mfd-btn mfd-btn--icon mfd-btn--quiet" type="button" [disabled]="route.pointIndex === 0" (click)="facade.skipRoutePoint(-1)" [attr.aria-label]="'resources.course.previous' | translate">
            <app-icon name="chevron-left" [size]="18" />
          </button>
          <button class="mfd-btn mfd-btn--icon mfd-btn--quiet" type="button" [disabled]="route.pointIndex >= route.pointTotal - 1" (click)="facade.skipRoutePoint(1)" [attr.aria-label]="'resources.course.next' | translate">
            <app-icon name="chevron-right" [size]="18" />
          </button>
        }
        <button class="mfd-btn mfd-btn--quiet" type="button" (click)="facade.clearNavigation()">{{ 'resources.course.stop' | translate }}</button>
      </section>
    } @else if (facade.navigating()) {
      <section>
        <p role="status">{{ 'resources.course.sending' | translate }}</p>
        <button class="mfd-btn mfd-btn--quiet" type="button" (click)="facade.clearNavigation()">{{ 'resources.course.stop' | translate }}</button>
      </section>
    }
  `,
  styles: `
    section {
      display: flex;
      align-items: center;
      max-width: 100%;
      padding-left: var(--space-4);
      background: var(--gb-surface);
      border: 1px solid var(--gb-hairline);
      border-radius: var(--radius-lg);
    }
    p { display: flex; flex: 1; flex-wrap: wrap; gap: 0 var(--space-2); min-width: 0; margin: 0; font-size: 0.875rem; color: var(--gb-text-value); }
    strong { font-weight: 500; overflow-wrap: anywhere; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActiveCourseComponent {
  protected readonly facade = inject(ResourcesFacadeService);
  private readonly course = toSignal(this.facade.course$, { initialValue: null });
  private readonly waypoints = toSignal(this.facade.waypoints$, { initialValue: [] });
  private readonly routes = toSignal(this.facade.routes$, { initialValue: [] });

  protected readonly vm = computed(() => {
    const course = this.course();
    const position = course?.nextPoint?.position;
    if (!course || !position) return null;
    const route = course.activeRoute;
    const saved = route && this.routes().find((entry) => route.href.endsWith(entry.id));
    const near = (lat: number, lon: number) =>
      Math.abs(lat - position.latitude) < 1e-6 && Math.abs(lon - position.longitude) < 1e-6;
    return {
      name: this.waypoints().find((wp) => wp.position && near(wp.position.latitude, wp.position.longitude))?.name
        || saved?.points.find((point) => near(point.lat, point.lon))?.name
        || `${position.latitude.toFixed(4)}, ${position.longitude.toFixed(4)}`,
      route: route && { ...route, name: saved?.name ?? route.name ?? '' },
    };
  });
}
