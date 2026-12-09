import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable } from 'rxjs';
import { map, distinctUntilChanged } from 'rxjs/operators';
import {
  UserPreferences,
  DEFAULT_PREFERENCES,
  ThemeMode,
  SpeedUnit,
  DepthUnit,
} from './preferences.schema';
import { migratePreferences } from './migrations';

const STORAGE_KEY = 'omi-preferences-v2';
const LEGACY_STORAGE_KEY = 'omi-preferences';
const LEGACY_THEME_KEY = 'omi-theme';

@Injectable({
  providedIn: 'root',
})
export class PreferencesService {
  private platformId = inject(PLATFORM_ID);

  private readonly _prefs$ = new BehaviorSubject<UserPreferences>(DEFAULT_PREFERENCES);

  /**
   * Observe all preferences
   */
  public readonly preferences$ = this._prefs$.asObservable();
  public readonly prefs$ = this.preferences$;

  constructor() {
    this.load();
  }

  /**
   * Strict getter for current snapshot
   */
  get snapshot(): UserPreferences {
    return this._prefs$.value;
  }

  /**
   * Observe a specific slice of preferences
   */
  select<T>(selector: (p: UserPreferences) => T): Observable<T> {
    return this.preferences$.pipe(map(selector), distinctUntilChanged());
  }

  update(patch: Partial<UserPreferences> | ((current: UserPreferences) => UserPreferences)): void {
    const current = this._prefs$.value;
    const next = typeof patch === 'function' ? patch(current) : { ...current, ...patch };

    // Safety check: ensure version is preserved
    next.version = DEFAULT_PREFERENCES.version;

    this._prefs$.next(next);
    this.save(next);
  }

  // Convenience methods
  setTheme(theme: ThemeMode): void {
    this.update({ theme });
    this.applyTheme(theme);
  }

  setSpeedUnit(speed: SpeedUnit): void {
    this.update((current) => ({
      ...current,
      units: { ...current.units, speed },
    }));
  }

  setDepthUnit(depth: DepthUnit): void {
    this.update((current) => ({
      ...current,
      units: { ...current.units, depth },
    }));
  }

  setChartAutoCenter(autoCenter: boolean): void {
    this.update((current) => ({
      ...current,
      chart: { ...current.chart, autoCenter },
    }));
  }

  setChartTrackLength(trackLengthMinutes: number): void {
    this.update((current) => ({
      ...current,
      chart: { ...current.chart, trackLengthMinutes },
    }));
  }

  setChartSource(source: 'signalk' | 'mock'): void {
    this.update((current) => ({
      ...current,
      chart: { ...current.chart, source },
    }));
  }

  setShallowThreshold(shallowThreshold: number): void {
    this.update({ shallowThreshold });
  }

  setMapSourceId(mapSourceId: string): void {
    this.update((current) => ({
      ...current,
      chart: { ...current.chart, mapSourceId },
    }));
  }

  toggleTheme(): void {
    const next = this.snapshot.theme === 'day' ? 'night' : 'day';
    this.setTheme(next);
  }

  private load(): void {
    if (!isPlatformBrowser(this.platformId)) return;

    // Single owner of the theme: apply it even when nothing is saved yet.
    this.applyTheme(this.snapshot.theme);
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      const legacyTheme = localStorage.getItem(LEGACY_THEME_KEY);
      if (!saved && !legacyRaw) {
        if (legacyTheme === 'day' || legacyTheme === 'night') this.setTheme(legacyTheme);
        localStorage.removeItem(LEGACY_THEME_KEY);
        return;
      }

      const legacy = legacyRaw ? migratePreferences(JSON.parse(legacyRaw)) : null;
      let prefs = saved ? migratePreferences(JSON.parse(saved)) : legacy!;
      if (saved && legacy) {
        // The retired settings service owned units and the shallow threshold under the legacy key.
        prefs = { ...prefs, units: legacy.units, shallowThreshold: legacy.shallowThreshold };
      }
      this._prefs$.next(prefs);
      this.applyTheme(prefs.theme);
      if (legacyRaw) {
        this.save(prefs);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    } catch (e) {
      console.warn('Failed to load preferences, using defaults', e);
    }
  }

  private save(prefs: UserPreferences): void {
    if (!isPlatformBrowser(this.platformId)) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  }

  private applyTheme(theme: ThemeMode): void {
    if (!isPlatformBrowser(this.platformId)) return;
    document.documentElement.setAttribute('data-theme', theme);
    document.body.setAttribute('data-theme', theme);
  }
}
