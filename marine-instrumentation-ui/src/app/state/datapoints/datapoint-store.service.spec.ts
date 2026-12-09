import { TestBed } from '@angular/core/testing';
import { PATHS } from '@omi/marine-data-contract';
import { DatapointStoreService } from './datapoint-store.service';

describe('DatapointStoreService heading fallback', () => {
  const heading = (store: DatapointStoreService) => store.getAll().find((p) => p.path === PATHS.navigation.headingTrue)?.value;

  it('keeps a real true heading sent in the same delta as the magnetic one', () => {
    const store = TestBed.inject(DatapointStoreService);
    const ts = Date.now();
    store.update([
      { path: PATHS.navigation.headingTrue, value: 1.15, timestamp: ts, source: 'gps' },
      { path: PATHS.navigation.headingMagnetic, value: 1.1, timestamp: ts, source: 'gps' },
    ]);
    expect(heading(store)).toBe(1.15);
  });

  it('falls back to the magnetic heading when no true heading exists', () => {
    const store = TestBed.inject(DatapointStoreService);
    store.update([{ path: PATHS.navigation.headingMagnetic, value: 1.1, timestamp: Date.now(), source: 'imu' }]);
    expect(heading(store)).toBe(1.1);
  });
});
