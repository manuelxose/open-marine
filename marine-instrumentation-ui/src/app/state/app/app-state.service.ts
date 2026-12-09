import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, map, distinctUntilChanged, shareReplay } from 'rxjs';
import { AlarmStoreService } from '../alarms/alarm-store.service';
import type { ThemeMode } from '../../core/preferences/preferences.schema';

export interface AppState {
  currentTheme: ThemeMode;
  isFullscreen: boolean;
  isOffline: boolean;
  activeAlertCount: number;
  lastError: AppError | null;
}

export interface AppError {
  code: string;
  message: string;
  timestamp: number;
}

@Injectable({ providedIn: 'root' })
export class AppStateService {
  private readonly alarmStore = inject(AlarmStoreService);

  private readonly _isFullscreen = new BehaviorSubject<boolean>(false);
  private readonly _lastError = new BehaviorSubject<AppError | null>(null);

  readonly isFullscreen$ = this._isFullscreen.asObservable();
  readonly lastError$ = this._lastError.asObservable();

  readonly activeAlertCount$ = this.alarmStore.activeAlarms$.pipe(
    map((alarms) => alarms.length),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  setFullscreen(value: boolean): void {
    this._isFullscreen.next(value);
  }

  setError(error: AppError | null): void {
    this._lastError.next(error);
  }

  reportError(code: string, message: string): void {
    this._lastError.next({ code, message, timestamp: Date.now() });
  }

  clearError(): void {
    this._lastError.next(null);
  }
}
