// Routes configuration
import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';

export const routes: Routes = [
  // Root redirect → chart (default home per DOC_3)
  {
    path: '',
    redirectTo: 'chart',
    pathMatch: 'full',
  },

  // First-run onboarding is the overlay wizard in app.ts (OnboardingService).
  {
    path: 'chart',
    loadComponent: () => import('./features/chart/chart.page').then(m => m.ChartPage),
    title: 'Chart',
  },
  {
    path: 'charts',
    redirectTo: ({ queryParams }) => inject(Router).createUrlTree(['/chart'], {
      queryParams: { ...queryParams, manager: 'maps' },
    }),
    pathMatch: 'full',
  },
  {
    path: 'dashboard',
    loadComponent: () => import('./features/dashboard/dashboard.page').then(m => m.DashboardPage),
    title: 'Dashboard',
  },
  {
    path: 'instruments',
    loadComponent: () => import('./features/instruments/instruments.page').then(m => m.InstrumentsPage),
    title: 'Instruments',
  },
  {
    path: 'vessels',
    loadComponent: () => import('./features/vessels/vessels.page').then(m => m.VesselsPage),
    title: 'Vessels',
  },
  {
    path: 'alarms',
    loadComponent: () => import('./features/alarms/alarms.page').then(m => m.AlarmsPage),
    title: 'Alarms',
  },
  {
    path: 'resources',
    loadComponent: () => import('./features/resources/resources.page').then(m => m.ResourcesPage),
    title: 'Resources',
  },
  {
    path: 'autopilot',
    loadComponent: () => import('./features/autopilot/autopilot.page').then(m => m.AutopilotPage),
    title: 'Autopilot',
  },
  {
    path: 'performance',
    loadComponent: () => import('./features/performance/performance.page').then(m => m.PerformancePage),
    title: 'Performance',
  },
  {
    path: 'diagnostics',
    loadComponent: () => import('./features/diagnostics/diagnostics.page').then(m => m.DiagnosticsPage),
    title: 'Banco de pruebas',
  },
  {
    path: 'system-diagnostics',
    loadComponent: () => import('./features/system-diagnostics/system-diagnostics.page').then(m => m.SystemDiagnosticsPage),
    title: 'System Diagnostics',
  },
  {
    path: 'settings',
    loadComponent: () => import('./features/settings/pages/settings.page').then(m => m.SettingsPage),
    title: 'Settings',
  },
  {
    path: 'widgets',
    redirectTo: 'instruments',
    pathMatch: 'full',
  },

  // Legend — standalone access from sidebar
  {
    path: 'legend',
    loadComponent: () =>
      import('./features/chart-legend/chart-legend-standalone.page').then(
        m => m.ChartLegendStandalonePage,
      ),
    title: 'Chart Legend | OMI',
  },
];
