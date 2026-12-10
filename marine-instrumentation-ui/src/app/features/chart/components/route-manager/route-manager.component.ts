import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { Observable, finalize, of, tap } from 'rxjs';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { LanguageService } from '../../../../core/services/language.service';
import { RouteStoreService, type Route } from '../../../../state/resources/route-store.service';
import { ResourcesFacadeService } from '../../../resources/resources-facade.service';
import { RouteService } from '../../services/route.service';

/** Save, follow and empty the chart's route, and bring back a saved one. */
@Component({
  selector: 'app-route-manager',
  standalone: true,
  imports: [DecimalPipe, TranslatePipe],
  template: `
    @if (waypoints().length > 0) {
      <label class="mfd-label">
        {{ 'resources.route_name' | translate }}
        <input class="mfd-field" type="text" [value]="name()" (input)="name.set($any($event.target).value)" />
      </label>
      @if (waypoints().length < 2) {
        <p class="mfd-note">{{ 'chart.weather_routing.need_two' | translate }}</p>
      } @else if (unsaved()) {
        <p class="mfd-note" role="status">{{ 'chart.route_manager.unsaved' | translate }}</p>
      }
      <div class="mfd-actions">
        <button class="mfd-btn mfd-btn--primary" type="button" [disabled]="!canSave()" (click)="navigate()">{{ 'resources.navigate' | translate }}</button>
        <button class="mfd-btn" type="button" [disabled]="!canSave()" (click)="save()">{{ 'resources.save' | translate }}</button>
        <button class="mfd-btn" type="button" [disabled]="waypoints().length < 2" (click)="routes.reverse()">{{ 'resources.reverse' | translate }}</button>
        <button class="mfd-btn mfd-btn--quiet" type="button" (click)="clear()">{{ 'chart.route_manager.clear' | translate }}</button>
      </div>
    }
    @if (saved().length > 0) {
      <section>
        <h3>{{ 'chart.route_manager.saved' | translate }}</h3>
        <ul class="mfd-rows">
          @for (route of saved(); track route.id) {
            <li>
              <span class="mfd-row__main">
                {{ route.name || ('resources.unnamed' | translate) }}
                <span class="mfd-row__meta">{{ route.points.length }} {{ 'resources.points' | translate }}, {{ route.totalDistanceNm | number: '1.1-1' }} NM</span>
              </span>
              <button class="mfd-btn" type="button" [attr.aria-label]="('chart.route_manager.load' | translate) + ' ' + route.name"
                [disabled]="busy() || route.points.length < 2 || (loaded()?.id === route.id && !unsaved())" (click)="load(route)">
                {{ 'chart.route_manager.load' | translate }}
              </button>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--space-3); margin-bottom: var(--space-3); }
    .mfd-note { margin: 0; }
    h3 { margin: 0; font-size: 0.875rem; font-weight: 400; color: var(--gb-text-unit); }
    li { display: flex; align-items: center; gap: var(--space-3); min-height: 56px; border-bottom: 1px solid var(--gb-hairline); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RouteManagerComponent {
  protected readonly routes = inject(RouteService);
  private readonly facade = inject(ResourcesFacadeService);
  private readonly language = inject(LanguageService);

  protected readonly waypoints = toSignal(this.routes.orderedWaypoints$, { initialValue: [] });
  protected readonly loaded = toSignal(this.routes.loadedRoute$, { initialValue: null });
  protected readonly unsaved = toSignal(this.routes.unsaved$, { initialValue: false });
  protected readonly saved = toSignal(inject(RouteStoreService).routes$, { initialValue: [] });
  protected readonly busy = signal(false);
  // Through a computed, so a background reload of the same route keeps what is being typed.
  private readonly loadedName = computed(() => this.loaded()?.name ?? '');
  protected readonly name = linkedSignal(() => this.loadedName());

  protected canSave(): boolean {
    return !this.busy() && this.waypoints().length >= 2 && this.name().trim().length > 0;
  }

  protected save(): void {
    this.run(this.routes.saveRoute(this.name().trim()));
  }

  /** Signal K follows saved routes only, so pending edits are saved first. */
  protected navigate(): void {
    const loaded = this.loaded();
    const current = loaded && !this.unsaved() && loaded.name === this.name().trim();
    this.run(
      (current ? of(loaded.id) : this.routes.saveRoute(this.name().trim()))
        .pipe(tap((id) => this.facade.navigateToRoute(id))),
    );
  }

  protected load(route: Route): void {
    if (this.discardUnsaved()) this.run(this.routes.loadRoute(route));
  }

  protected clear(): void {
    if (this.discardUnsaved()) this.routes.clear();
  }

  private discardUnsaved(): boolean {
    return !this.unsaved() || this.waypoints().length < 2 || window.confirm(this.language.translate('chart.route_manager.discard'));
  }

  private run(action: Observable<unknown>): void {
    this.busy.set(true);
    // Failures are reported by the stores.
    action.pipe(finalize(() => this.busy.set(false))).subscribe({ error: () => undefined });
  }
}
