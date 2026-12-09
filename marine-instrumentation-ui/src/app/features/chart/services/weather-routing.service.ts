import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, take } from 'rxjs';
import { APP_ENVIRONMENT } from '../../../core/config/app-environment.token';
import { PerformanceService } from '../../performance/performance.service';
import { ChartSettingsService } from '../../../state/chart/chart-settings.service';
import { VesselProfileService } from '../../../state/vessel/vessel-profile.service';
import { RouteService } from './route.service';

export interface WeatherRoutePoint {
  latitude: number;
  longitude: number;
  time: string;
  headingDeg: number | null;
  twsKn: number | null;
  twaDeg: number | null;
  boatSpeedKn: number | null;
  sogKn: number | null;
}

export interface WeatherRouteResult {
  reached: boolean;
  track: WeatherRoutePoint[];
  waypoints: WeatherRoutePoint[];
  /** Each isochrone is cut where it would cross land. */
  isochrones: Array<{ time: string; lines: Array<Array<[number, number]>> }>;
  summary: { departure: string; arrival: string | null; durationHours: number; distanceNm: number; stepMinutes: number };
  sources: { wind: string | null; currents: string | null; coastline: string };
  warnings: string[];
}

/** Isochrone weather routing between the route's first and last waypoints (chart engine POST /routing/weather). */
@Injectable({ providedIn: 'root' })
export class WeatherRoutingService {
  private readonly http = inject(HttpClient);
  private readonly env = inject(APP_ENVIRONMENT);
  private readonly routes = inject(RouteService);
  private readonly performance = inject(PerformanceService);
  private readonly chartSettings = inject(ChartSettingsService);
  private readonly vesselProfile = inject(VesselProfileService);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly result = signal<WeatherRouteResult | null>(null);
  /** Lines for the chart: isochrones and the full track as [lon, lat]. */
  readonly mapLines = computed(() => {
    const result = this.result();
    return result && {
      isochrones: result.isochrones.flatMap((iso) => iso.lines),
      track: result.track.map((p): [number, number] => [p.longitude, p.latitude]),
    };
  });

  async plan(useCurrents: boolean): Promise<void> {
    const polar = this.performance.snapshot;
    const [waypoints, plan, settings, profile] = await Promise.all([
      firstValueFrom(this.routes.orderedWaypoints$.pipe(take(1))),
      firstValueFrom(this.routes.plan$.pipe(take(1))),
      firstValueFrom(this.chartSettings.settings$.pipe(take(1))),
      firstValueFrom(this.vesselProfile.profile$.pipe(take(1))),
    ]);
    // Same depth the ENC route check uses: the chart safety depth, never less than the draft.
    const safetyDepthM = Math.min(50, Math.max(0, settings.safetyDepth || 0, profile.draft || 0));
    const start = waypoints[0];
    const end = waypoints[waypoints.length - 1];
    if (!polar || !start || !end || waypoints.length < 2) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const result = await firstValueFrom(this.http.post<WeatherRouteResult>(`${this.env.chartEngineApiUrl.replace(/\/$/, '')}/routing/weather`, {
        start: { latitude: start.lat, longitude: start.lon },
        end: { latitude: end.lat, longitude: end.lon },
        departure: plan.departure ?? new Date().toISOString(),
        polar: { twa: polar.twaValues, tws: polar.twsValues, speeds: polar.data },
        useCurrents,
        safetyDepthM,
      }));
      this.result.set(result);
    } catch (err) {
      this.result.set(null);
      this.error.set(err instanceof HttpErrorResponse
        ? (err.error as { message?: string } | null)?.message ?? err.message
        : String(err));
    } finally {
      this.loading.set(false);
    }
  }

  /** Puts the weather route's turning points between the route's start and destination. */
  async apply(): Promise<void> {
    const result = this.result();
    // Not reached: the last leg to the destination is unchecked, so the route is not offered.
    if (!result?.reached) return;
    const turns = result.waypoints.slice(1, -1);
    try {
      await firstValueFrom(this.routes.replaceBetweenEnds(turns.map((p) => ({ lat: p.latitude, lon: p.longitude }))), { defaultValue: undefined });
      this.result.set(null);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    }
  }

  clear(): void {
    this.result.set(null);
    this.error.set(null);
  }
}
