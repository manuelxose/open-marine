import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { PreferencesService } from './preferences.service';

describe('PreferencesService legacy key migration', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('keeps v2 theme/chart but takes units and shallow threshold from the legacy key, then drops it', () => {
    localStorage.setItem(
      'omi-preferences-v2',
      JSON.stringify({ version: 1, theme: 'night', units: { speed: 'kn', depth: 'm' }, chart: { autoCenter: false, trackLengthMinutes: 10, source: 'signalk', mapSourceId: 'x' }, shallowThreshold: 3 }),
    );
    localStorage.setItem(
      'omi-preferences',
      JSON.stringify({ speedUnit: 'km/h', depthUnit: 'ft', shallowThreshold: 5, theme: 'day' }),
    );

    const prefs = TestBed.inject(PreferencesService).snapshot;

    expect(prefs.theme).toBe('night');
    expect(prefs.chart.autoCenter).toBe(false);
    expect(prefs.units).toEqual({ speed: 'km/h', depth: 'ft' });
    expect(prefs.shallowThreshold).toBe(5);
    expect(localStorage.getItem('omi-preferences')).toBeNull();
    expect(JSON.parse(localStorage.getItem('omi-preferences-v2')!).units.speed).toBe('km/h');
  });

  it('adopts the legacy preferences whole when no v2 data exists', () => {
    localStorage.setItem('omi-preferences', JSON.stringify({ speedUnit: 'm/s', depthUnit: 'm', theme: 'night' }));

    const prefs = TestBed.inject(PreferencesService).snapshot;

    expect(prefs.theme).toBe('night');
    expect(prefs.units.speed).toBe('m/s');
    expect(localStorage.getItem('omi-preferences')).toBeNull();
  });
});

describe('PreferencesService theme cycle', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('toggles day → dusk → night → day and applies each to the document', () => {
    const service = TestBed.inject(PreferencesService);
    service.setTheme('day');
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      service.toggleTheme();
      seen.push(document.documentElement.getAttribute('data-theme') ?? '');
    }
    expect(seen).toEqual(['dusk', 'night', 'day']);
    expect(service.snapshot.theme).toBe('day');
  });

  it('keeps a saved dusk theme across a reload', () => {
    TestBed.inject(PreferencesService).setTheme('dusk');
    TestBed.resetTestingModule();
    expect(TestBed.inject(PreferencesService).snapshot.theme).toBe('dusk');
  });
});
