import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, catchError, finalize, of, tap } from 'rxjs';
import { APP_ENVIRONMENT } from '../../core/config/app-environment.token';
import type { EnvironmentalLayerId } from '../../state/chart/chart-settings.service';

export type EnvironmentalDataState = 'observed' | 'forecast' | 'cached' | 'stale' | 'unavailable';
export type CompatibleChartKind = 'raster' | 'vector' | 'bathymetry';

export interface EnvironmentalLayerDescriptor {
  id: EnvironmentalLayerId;
  label: string;
  unit: string;
  provider: string;
  renderKind: 'raster' | 'vector' | 'timeseries';
  state: EnvironmentalDataState;
  available: boolean;
  attribution: string;
  minZoom: number;
  maxZoom: number;
  tileUrl?: string;
  vectorUrl?: string;
  updatedAt?: string;
  validTimes: string[];
  compatibleMapKinds?: CompatibleChartKind[];
  coverage?: [number, number, number, number];
  compatibilityNote?: string;
  message?: string;
}

export interface TideStation {
  id: string;
  source: 'ihm' | 'noaa';
  name: string;
  latitude: number;
  longitude: number;
}

export interface TideExtreme {
  /** ISO time, UTC. */
  at: string;
  heightMeters: number;
  type: 'high' | 'low';
}

/** Tide predictions for one station over a time window (chart engine `/tides/stations/:id`). */
export interface TideWindow {
  station: TideStation;
  datum: string;
  from: string;
  to: string;
  extremes: TideExtreme[];
  curve: Array<{ at: string; heightMeters: number }>;
  state: 'forecast' | 'cached' | 'stale';
  fetchedAt: string;
  attribution: string;
}

@Injectable({ providedIn: 'root' })
export class EnvironmentApiService {
  private readonly http = inject(HttpClient);
  private readonly env = inject(APP_ENVIRONMENT);
  private readonly baseUrl = this.env.chartEngineApiUrl.replace(/\/$/, '');
  private readonly layersSubject = new BehaviorSubject<EnvironmentalLayerDescriptor[]>([]);
  private readonly loadingSubject = new BehaviorSubject(false);
  private readonly errorSubject = new BehaviorSubject<string | null>(null);

  readonly layers$ = this.layersSubject.asObservable();
  readonly loading$ = this.loadingSubject.asObservable();
  readonly error$ = this.errorSubject.asObservable();

  refresh() {
    this.loadingSubject.next(true);
    this.errorSubject.next(null);
    return this.http.get<{ layers: EnvironmentalLayerDescriptor[] }>(`${this.baseUrl}/environment/catalog`).pipe(
      tap(({ layers }) => this.layersSubject.next(layers.map((layer) => this.normalize(layer)))),
      catchError((error: unknown) => {
        this.errorSubject.next(error instanceof Error ? error.message : 'Environmental service unavailable');
        this.layersSubject.next([]);
        return of({ layers: [] as EnvironmentalLayerDescriptor[] });
      }),
      finalize(() => this.loadingSubject.next(false)),
    );
  }

  getTideStations(bbox: readonly number[]) {
    return this.http.get<{ stations: TideStation[]; errors: string[] }>(`${this.baseUrl}/tides/stations`, {
      params: new HttpParams().set('bbox', bbox.map((value) => value.toFixed(4)).join(',')),
    });
  }

  getTideWindow(stationId: string, from: Date, hours: number) {
    return this.http.get<TideWindow>(`${this.baseUrl}/tides/stations/${encodeURIComponent(stationId)}`, {
      params: new HttpParams().set('from', from.toISOString()).set('hours', hours),
    });
  }

  private normalize(layer: EnvironmentalLayerDescriptor): EnvironmentalLayerDescriptor {
    const replaceHost = (url: string) => url.replace(/^https?:\/\/localhost:8088/i, this.baseUrl);
    return {
      ...layer,
      ...(layer.tileUrl ? { tileUrl: replaceHost(layer.tileUrl) } : {}),
      ...(layer.vectorUrl ? { vectorUrl: replaceHost(layer.vectorUrl) } : {}),
    };
  }
}
