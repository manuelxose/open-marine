import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { PATHS } from '@omi/marine-data-contract';
import { firstValueFrom } from 'rxjs';
import { APP_ENVIRONMENT, buildEnvironment } from '../../../core/config/app-environment.token';
import { AlarmStoreService } from '../../../state/alarms/alarm-store.service';
import { DatapointStoreService } from '../../../state/datapoints/datapoint-store.service';
import { AlarmsFacadeService } from './alarms-facade.service';

describe('AlarmsFacadeService GPS alarm', () => {
  afterEach(() => vi.useRealTimers());

  it('says there is no position when none has arrived, and for how long once it is lost', async () => {
    vi.useFakeTimers();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_ENVIRONMENT, useValue: buildEnvironment('boat') },
      ],
    });
    TestBed.inject(AlarmsFacadeService);
    const message = async () =>
      (await firstValueFrom(TestBed.inject(AlarmStoreService).activeAlarms$)).find((alarm) => alarm.id === 'gps-lost')?.message;

    vi.advanceTimersByTime(1000);
    expect(await message()).toBe('No GPS position received');

    TestBed.inject(DatapointStoreService).update([
      { path: PATHS.navigation.position, value: { latitude: 42, longitude: -8 }, timestamp: Date.now() - 600_000, source: 'test' },
    ]);
    vi.advanceTimersByTime(1000);
    expect(await message()).toMatch(/^GPS lost for 60\d s$/);
  });
});
