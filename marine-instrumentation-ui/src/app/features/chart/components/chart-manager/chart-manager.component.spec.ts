import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { APP_ENVIRONMENT, buildEnvironment } from '../../../../core/config/app-environment.token';
import type { ChartDownloadRequest } from '../../../../data-access/chart/chart-remote-catalog.service';
import type { ChartControlsVm, ChartImportJobVm, ChartSourceOptionVm } from '../../types/chart-vm';
import { ChartManagerComponent } from './chart-manager.component';

const missing = (id: string): ChartSourceOptionVm => ({
  id, label: id.toUpperCase(), kind: 'vector', available: false, availability: 'missing-tiles',
  reason: 'The file of this chart is missing.', local: true, offline: true, category: 'local',
});

const setup = (source: ChartSourceOptionVm, chartJobs: ChartImportJobVm[] = []) => {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: APP_ENVIRONMENT, useValue: buildEnvironment('localhost') },
    ],
  });
  const fixture = TestBed.createComponent(ChartManagerComponent);
  fixture.componentRef.setInput('vm', {
    chartEngineOnline: true, sourceId: 'osm-raster', chartSources: [source], baseChartSources: [],
    localChartSources: [source], chartJobs, mapErrors: [],
  } as unknown as ChartControlsVm);
  fixture.componentRef.setInput('open', true);
  fixture.detectChanges();
  const restored: ChartDownloadRequest[] = [];
  fixture.componentInstance.downloadChart.subscribe((request) => restored.push(request));
  const row = fixture.nativeElement.querySelector('.source') as HTMLElement;
  return { manager: fixture.componentInstance, restored, row, button: row.querySelector<HTMLButtonElement>('.source__main + .mfd-btn')! };
};

describe('ChartManagerComponent: a local chart whose file is missing', () => {
  it('downloads a NOAA cell again under the id it was registered with', () => {
    const { restored, button } = setup(missing('us5lgbcf'));
    button.click();
    expect(restored).toEqual([{ providerId: 'noaa-enc', chartId: 'noaa-us5lgbcf', id: 'us5lgbcf', label: 'US5LGBCF' }]);
  });

  it('downloads any other catalogue chart again from the source its id names', () => {
    const { restored, button } = setup(missing('euris-ienc-1h7d1430'));
    button.click();
    expect(restored).toEqual([{ providerId: 'euris-ienc', chartId: 'euris-ienc-1h7d1430', id: 'euris-ienc-1h7d1430', label: 'EURIS-IENC-1H7D1430' }]);
  });

  it('opens the import form, filled in, for any other chart', () => {
    const { manager, restored, button } = setup(missing('rias-baixas'));
    button.click();
    expect(restored).toEqual([]);
    expect(manager.section()).toBe('offline');
    expect([manager.importId, manager.importLabel]).toEqual(['rias-baixas', 'RIAS-BAIXAS']);
  });

  it('blocks a second download while one runs, and shows why the last one failed', () => {
    const job: ChartImportJobVm = { id: 'j', kind: 'enc-download', chartId: 'us5lgbcf', label: 'US5LGBCF', status: 'running' };
    expect(setup(missing('us5lgbcf'), [job]).button.disabled).toBe(true);
    TestBed.resetTestingModule();
    const failed = setup(missing('us5lgbcf'), [{ ...job, status: 'failed', error: 'fetch failed' }]);
    expect(failed.button.disabled).toBe(false);
    expect(failed.row.textContent).toContain('fetch failed');
  });
});

describe('ChartManagerComponent: diagnostics', () => {
  afterEach(() => vi.useRealTimers());

  it('refreshes by itself while the tab is on screen, and stops when it is left', () => {
    vi.useFakeTimers();
    const { manager } = setup(missing('rias-baixas'));
    const http = TestBed.inject(HttpTestingController);
    const pending = () => http.match((request) => request.url.endsWith('/health/diagnostics'));

    manager.selectSection('diagnostics');
    pending()[0]!.flush({ status: 'ok', xyzProviders: [], wmsProviders: [], environmentSync: { enabled: false } });
    manager.reportDone.set('Report copied');
    vi.advanceTimersByTime(15_000);
    const refreshed = pending();
    expect(refreshed.length).toBe(1);
    // A background refresh does not wipe what the user just did.
    expect(manager.reportDone()).toBe('Report copied');
    refreshed[0]!.flush({ status: 'ok', xyzProviders: [], wmsProviders: [], environmentSync: { enabled: false } });

    manager.selectSection('active');
    vi.advanceTimersByTime(60_000);
    expect(pending().length).toBe(0);
  });

  // Returns a promise instead of being `async`: an async test in this file breaks the test bundle
  // (the component loses its `isJobActive` field) when it runs next to the chart-downloads spec.
  it('saves the report as a file where the browser has no clipboard', () => {
    const { manager } = setup(missing('rias-baixas'));
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    URL.createObjectURL = vi.fn(() => 'blob:report');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    manager.copyReport();

    return Promise.resolve().then(() => Promise.resolve()).then(() => {
      expect(click).toHaveBeenCalledTimes(1);
      expect(manager.reportDone()).toBe('Report saved as a file');
      vi.unstubAllGlobals();
    });
  });
});
