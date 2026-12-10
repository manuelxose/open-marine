import { Component, ChangeDetectionStrategy, inject, computed } from '@angular/core';

import { DragDropModule, CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { toSignal } from '@angular/core/rxjs-interop';
import { LayoutService } from '../../../../core/services/layout.service';
import { getInstrumentById } from '../../../instruments/data/instrument-catalog';
import {
  WIDGET_DEFINITIONS,
  type WidgetDefinition,
  type WidgetConfig,
} from '../../../../core/models/widget.models';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { FormsModule } from '@angular/forms';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { AppToggleComponent } from '../../../../shared/components/app-toggle/app-toggle.component';

interface DashboardItem {
  config: WidgetConfig;
  definition: WidgetDefinition | undefined;
  title: string;
}

@Component({
  selector: 'app-dashboard-widgets-settings',
  standalone: true,
  imports: [DragDropModule, FormsModule, TranslatePipe, AppIconComponent, AppToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div cdkDropList [cdkDropListData]="dashboardWidgets()" (cdkDropListDropped)="onDrop($event)">
      @for (item of dashboardWidgets(); track item.config.id) {
        @let title = item.title | translate;
        <div class="setting-item" cdkDrag>
          <span class="drag" cdkDragHandle aria-hidden="true"><app-icon name="menu" [size]="18" /></span>
          <div class="setting-info">
            <span class="setting-label">{{ title }}</span>
            <span class="setting-description">{{ item.definition?.description || '' | translate }}</span>
          </div>
          <app-toggle [ariaLabel]="title" [ngModel]="item.config.visible" (ngModelChange)="toggleVisibility(item.config.id)" />
        </div>
      }
    </div>
    <div class="setting-item">
      <button class="mfd-btn" type="button" (click)="resetAll()">{{ 'settings.widgets.reset' | translate }}</button>
    </div>
  `,
  styleUrl: '../../settings-panel.scss',
  styles: `
    .setting-info { margin-right: auto; }
    .drag { display: flex; color: var(--gb-text-muted); cursor: grab; }
    .cdk-drag-preview { background: var(--gb-surface); outline: 1px solid var(--gb-text-unit); }
    .cdk-drag-placeholder { opacity: 0.3; }
  `,
})
export class DashboardWidgetsSettingsComponent {
  private readonly layoutService = inject(LayoutService);

  private readonly layoutSignal = toSignal(this.layoutService.layout$, {
    initialValue: this.layoutService.getSnapshot(),
  });

  readonly dashboardWidgets = computed<DashboardItem[]>(() => {
    const layout = this.layoutSignal();
    return layout.widgets
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((config) => {
        const definition = WIDGET_DEFINITIONS.find((def) => def.id === config.id);
        return { config, definition, title: definition?.title ?? getInstrumentById(config.refId)?.label ?? config.refId };
      });
  });

  toggleVisibility(widgetId: string): void {
    this.layoutService.toggleWidget(widgetId);
  }

  onDrop(event: CdkDragDrop<DashboardItem[]>): void {
    const ordered = this.dashboardWidgets().map((item) => item.config.id);
    moveItemInArray(ordered, event.previousIndex, event.currentIndex);
    this.layoutService.reorderWidgets(ordered);
  }

  resetAll(): void {
    this.layoutService.reset();
  }
}
