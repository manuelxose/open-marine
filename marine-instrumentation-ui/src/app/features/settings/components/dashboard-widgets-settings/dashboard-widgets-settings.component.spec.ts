import { TestBed } from '@angular/core/testing';
import { LayoutService } from '../../../../core/services/layout.service';
import { DashboardWidgetsSettingsComponent } from './dashboard-widgets-settings.component';

describe('DashboardWidgetsSettingsComponent', () => {
  it('hides every kind of panel on the dashboard itself', () => {
    localStorage.removeItem('omi-layout');
    const layout = TestBed.inject(LayoutService);
    const component = TestBed.createComponent(DashboardWidgetsSettingsComponent).componentInstance;
    const before = layout.getVisibleWidgets().map((widget) => widget.id);
    expect(before.length).toBeGreaterThan(0);
    before.forEach((id) => component.toggleVisibility(id));
    expect(layout.getVisibleWidgets()).toEqual([]);
    component.resetAll();
    expect(layout.getVisibleWidgets().map((widget) => widget.id)).toEqual(before);
  });
});
