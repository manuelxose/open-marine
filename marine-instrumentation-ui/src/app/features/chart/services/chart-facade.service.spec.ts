import { TestBed } from '@angular/core/testing';
import { ChartFacadeService } from './chart-facade.service';
import { DatapointStoreService } from '../../../state/datapoints/datapoint-store.service';
import { ChartSettingsService } from '../../../state/chart/chart-settings.service';
import { WaypointService } from './waypoint.service';
import { RouteService } from './route.service';
import { SignalKClientService } from '../../../data-access/signalk/signalk-client.service';
import { BehaviorSubject } from 'rxjs';
import { firstValueFrom } from 'rxjs'; // Fix import
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { APP_ENVIRONMENT, type AppEnvironment } from '../../../core/config/app-environment.token';
import { PreferencesService } from '../../../core/preferences/preferences.service';

const environment: AppEnvironment = {
  signalKBaseUrl: 'http://localhost:3000/signalk/v1/api',
  signalKWsUrl: 'ws://localhost:3000/signalk/v1/stream',
  autopilotApiUrl: 'http://localhost:3990',
  testBenchApiUrl: 'http://localhost:4100',
  chartEngineApiUrl: 'http://localhost:8088',
  weatherApiUrl: 'https://api.open-meteo.com/v1/forecast',
};

describe('ChartFacadeService', () => {
  let service: ChartFacadeService;

  beforeEach(() => {
    // The chart picked in one test must not be the saved one in the next.
    localStorage.clear();
    // Mock dependencies
    const datapointStoreMock = {
      state$: new BehaviorSubject(new Map()),
      observe: () => new BehaviorSubject(null),
      observeHistory: () => new BehaviorSubject([]),
      trackPoints$: new BehaviorSubject([]),
    };
    const chartSettingsMock = {
      settings$: new BehaviorSubject({}),
      snapshot: {},
    };
    const waypointServiceMock = {
      waypoints$: new BehaviorSubject([]),
      activeId$: new BehaviorSubject(null),
    };
    const routeServiceMock = {
      activeRoute$: new BehaviorSubject(null),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        ChartFacadeService,
        { provide: APP_ENVIRONMENT, useValue: environment },
        { provide: DatapointStoreService, useValue: datapointStoreMock },
        { provide: ChartSettingsService, useValue: chartSettingsMock },
        { provide: WaypointService, useValue: waypointServiceMock },
        { provide: RouteService, useValue: routeServiceMock },
        { provide: SignalKClientService, useValue: { connected$: new BehaviorSubject(false) } },
      ],
    });
    service = TestBed.inject(ChartFacadeService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should initialize with north-up orientation', async () => {
    const orientation = await firstValueFrom(service.orientation$);
    expect(orientation).toBe('north-up');
  });

  it('should toggle orientation', async () => {
    service.toggleOrientation();
    let orientation = await firstValueFrom(service.orientation$);
    expect(orientation).toBe('course-up');

    service.toggleOrientation();
    orientation = await firstValueFrom(service.orientation$);
    expect(orientation).toBe('north-up');
  });

  it('falls back to OpenStreetMap after the active base source fails', async () => {
    await service.selectChartSource('satellite');
    expect((await firstValueFrom(service.baseSource$)).id).toBe('satellite');

    service.fallbackToDefaultSource('tile provider failed repeatedly');

    expect((await firstValueFrom(service.baseSource$)).id).toBe('osm-raster');
    expect((await firstValueFrom(service.controlsVm$)).mapErrors[0]?.message)
      .toContain('Falling back to OpenStreetMap');
  });

  it('cycles the quick map action through available real sources', async () => {
    await service.selectChartSource('osm-raster');

    await service.selectNextAvailableChartSource();

    expect((await firstValueFrom(service.baseSource$)).id).toBe('satellite');
  });

  describe('with the chart engine stopped', () => {
    const CHARTS = 'http://localhost:8088/charts';
    const START = '/api/chart-engine/start';
    let http: HttpTestingController;
    const settle = () => new Promise((resolve) => setTimeout(resolve));
    const activeId = async () => (await firstValueFrom(service.baseSource$)).id;
    const engineDown = () => http.expectOne(CHARTS).error(new ProgressEvent('error'));

    beforeEach(async () => {
      http = TestBed.inject(HttpTestingController);
      await service.selectChartSource('osm-raster');
    });

    it('lets every built-in chart be picked', async () => {
      const { baseChartSources } = await firstValueFrom(service.controlsVm$);
      expect(baseChartSources.map(({ id, availability }) => [id, availability])).toEqual([
        ['osm-raster', 'available'],
        ['satellite', 'available'],
        ['nautical', 'available'],
        ['gebco', 'needs-engine'],
        ['emodnet-bathymetry', 'needs-engine'],
        ['noaa-wms', 'out-of-coverage'],
        ['ihm-enc-wms', 'needs-engine'],
        ['kartverket-charts', 'out-of-coverage'],
        ['traficom-charts', 'out-of-coverage'],
        ['bsh-charts', 'out-of-coverage'],
        ['chs-nonna', 'out-of-coverage'],
      ]);
    });

    it('starts the engine for a chart that needs it, then shows the chart', async () => {
      const picked = service.selectChartSource('emodnet-bathymetry');
      engineDown();
      await settle();
      http.expectOne({ method: 'POST', url: START }).flush({ status: 'online' });
      await settle();
      http.expectOne(CHARTS).flush({ charts: [{ id: 'emodnet-bathymetry', label: 'EMODnet', kind: 'bathymetry', available: true, tileUrl: 'http://localhost:8088/x/{z}/{x}/{y}.png' }] });

      expect(await picked).toBe(true);
      expect(await activeId()).toBe('emodnet-bathymetry');
    });

    it('keeps the current chart and says why when the engine does not start', async () => {
      const picked = service.selectChartSource('gebco');
      engineDown();
      await settle();
      http.expectOne(START).flush({ message: 'no tsx' }, { status: 503, statusText: 'Service Unavailable' });

      expect(await picked).toBe(false);
      expect(await activeId()).toBe('osm-raster');
      expect((await firstValueFrom(service.controlsVm$)).chartEngineMessage).toBe('no tsx');
    });

    it('shows the saved local chart again after a reload', async () => {
      TestBed.inject(PreferencesService).setMapSourceId('rias-baixas');
      const reloaded = TestBed.runInInjectionContext(() => new ChartFacadeService());
      http.expectOne(CHARTS).flush({ charts: [{ id: 'rias-baixas', label: 'Rías Baixas', kind: 'raster', available: true, tileUrl: 'http://localhost:8088/x/{z}/{x}/{y}.png' }] });
      await settle();
      expect((await firstValueFrom(reloaded.baseSource$)).id).toBe('rias-baixas');
    });

    it('does not replace a chart picked while the engine was starting', async () => {
      const slow = service.selectChartSource('gebco');
      engineDown();
      await settle();
      await service.selectChartSource('satellite');
      http.expectOne(START).flush({ status: 'online' });
      await settle();
      http.expectOne(CHARTS).flush({ charts: [] });

      expect(await slow).toBe(false);
      expect(await activeId()).toBe('satellite');
    });
  });
});
