import { TestBed } from '@angular/core/testing';
import { AlarmSeverity } from '../../core/models/alarm.models';
import { AlarmStoreService } from './alarm-store.service';
import { AnchorWatchService } from './anchor-watch.service';

describe('AnchorWatchService', () => {
  beforeEach(() => {
    localStorage.removeItem('omi-anchor-watch');
    TestBed.configureTestingModule({});
  });

  it('keeps one anchor in the alarm store, shared by the chart and the Alarms page', () => {
    const service = TestBed.inject(AnchorWatchService);
    const store = TestBed.inject(AlarmStoreService);

    service.toggle([-8.8, 42.2], 50);
    expect(service.snapshot.active).toBe(true);
    expect(service.snapshot.config?.anchorPosition).toEqual([-8.8, 42.2]);
    expect(service.snapshot.config?.radiusMeters).toBe(50);
    expect(service.snapshot.alarmActive).toBe(false);

    // The background monitor (AlarmsFacadeService) raises the same alarm on drag.
    store.triggerAlarm('anchor-watch', 'anchor-watch', AlarmSeverity.Critical, 'ANCHOR DRAG DETECTED', {
      anchorPosition: { lat: 42.2, lon: -8.8 },
      radius: 50,
      currentDistance: 80,
    });
    expect(service.snapshot.alarmActive).toBe(true);
    expect(service.snapshot.currentDistanceMeters).toBe(80);

    service.toggle(null);
    expect(service.snapshot.active).toBe(false);
  });

  it('moves an anchor the chart stored under its old key into the alarm store', () => {
    localStorage.setItem(
      'omi-anchor-watch',
      JSON.stringify({ anchorPosition: [-8.7, 42.1], radiusMeters: 60, activatedAt: 1000 }),
    );
    const service = TestBed.inject(AnchorWatchService);

    expect(service.snapshot.config).toEqual({ anchorPosition: [-8.7, 42.1], radiusMeters: 60, activatedAt: 1000 });
    expect(localStorage.getItem('omi-anchor-watch')).toBeNull();
  });

  it('leaves the anchor AlarmsFacadeService persisted under the same key alone', () => {
    const saved = JSON.stringify({ active: true, anchorPosition: { lat: 42, lon: -8 }, radius: 40, setAt: 1 });
    localStorage.setItem('omi-anchor-watch', saved);
    TestBed.inject(AnchorWatchService);

    expect(localStorage.getItem('omi-anchor-watch')).toBe(saved);
  });
});
