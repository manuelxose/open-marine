import { Component, ChangeDetectionStrategy, inject, computed } from '@angular/core';

import { DragDropModule, CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { toSignal } from '@angular/core/rxjs-interop';
import { LayoutService } from '../../../../core/services/layout.service';
import { DashboardLayoutService } from '../../../dashboard/services/dashboard-layout.service';
import {
  WIDGET_DEFINITIONS,
  type WidgetDefinition,
  type WidgetConfig,
} from '../../../../core/models/widget.models';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import {
  AppIconComponent,
  type IconName,
} from '../../../../shared/components/app-icon/app-icon.component';

interface DashboardItem {
  config: WidgetConfig;
  definition: WidgetDefinition | undefined;
}

@Component({
  selector: 'app-dashboard-widgets-settings',
  standalone: true,
  imports: [DragDropModule, TranslatePipe, AppIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dws">
      <!-- Widget list with drag & drop -->
      <div
        class="dws-list"
        cdkDropList
        [cdkDropListData]="dashboardWidgets()"
        (cdkDropListDropped)="onDrop($event)"
      >
        @for (item of dashboardWidgets(); track item.config.id) {
          <div class="dws-item" [class.dws-item--hidden]="!item.config.visible" cdkDrag>
            <button class="dws-item__drag" cdkDragHandle aria-label="Reorder">
              <app-icon name="menu" size="14"></app-icon>
            </button>

            <div class="dws-item__info">
              <app-icon [name]="categoryIcon(item.definition)" size="16"></app-icon>
              <div class="dws-item__text">
                <span class="dws-item__label">{{
                  item.definition?.title || item.config.id | translate
                }}</span>
                <span class="dws-item__desc">{{
                  item.definition?.description || '' | translate
                }}</span>
              </div>
            </div>

            <div class="dws-item__controls">
              <span class="dws-item__size">{{ item.definition?.size || '–' }}</span>
              <button
                class="toggle-btn"
                [class.active]="item.config.visible"
                (click)="toggleVisibility(item.config.id)"
                [attr.aria-label]="item.config.visible ? 'Hide' : 'Show'"
              >
                <span class="toggle-slider"></span>
              </button>
            </div>
          </div>
        }
      </div>

      <!-- Reset -->
      <button class="dws-reset" (click)="resetAll()">
        <app-icon name="settings" size="14"></app-icon>
        {{ 'settings.widgets.reset' | translate }}
      </button>
    </div>
  `,
  styleUrl: './dashboard-widgets-settings.component.scss',
})
export class DashboardWidgetsSettingsComponent {
  private readonly layoutService = inject(LayoutService);
  private readonly dashLayout = inject(DashboardLayoutService);

  private readonly layoutSignal = toSignal(this.layoutService.layout$, {
    initialValue: this.layoutService.getSnapshot(),
  });

  readonly dashboardWidgets = computed<DashboardItem[]>(() => {
    const layout = this.layoutSignal();
    return layout.widgets
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((config) => ({
        config,
        definition: WIDGET_DEFINITIONS.find((def) => def.id === config.id),
      }));
  });

  categoryIcon(definition: WidgetDefinition | undefined): IconName {
    switch (definition?.category) {
      case 'navigation':
        return 'compass';
      case 'environment':
        return 'wind';
      case 'electrical':
        return 'battery';
      case 'system':
        return 'settings';
      default:
        return 'activity';
    }
  }

  toggleVisibility(widgetId: string): void {
    // Try DashboardLayoutService first
    const dashWidgets = this.dashLayout.getAllWidgets();
    if (dashWidgets.some((w) => w.id === widgetId)) {
      this.dashLayout.toggleWidget(widgetId);
    } else {
      this.layoutService.toggleWidget(widgetId);
    }
  }

  onDrop(event: CdkDragDrop<DashboardItem[]>): void {
    const ordered = this.dashboardWidgets().map((item) => item.config.id);
    moveItemInArray(ordered, event.previousIndex, event.currentIndex);
    this.layoutService.reorderWidgets(ordered);
  }

  resetAll(): void {
    this.dashLayout.reset();
    this.layoutService.reset();
  }
}
