import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { PATHS } from '@omi/marine-data-contract';
import { BehaviorSubject, Observable, Subject, catchError, combineLatest, distinctUntilChanged, map, merge, of, shareReplay, startWith, switchMap, timer } from 'rxjs';
import { APP_ENVIRONMENT } from '../../core/config/app-environment.token';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import { isPositionValue } from '../../state/datapoints/datapoint.selectors';

const VIGO = { latitude: 42.2406, longitude: -8.7207, name: 'Vigo' } as const;
const REFRESH_MS = 15 * 60 * 1000;

export type WeatherCondition = 'clear' | 'partly-cloudy' | 'cloudy' | 'fog' | 'rain' | 'storm' | 'snow';

export interface WeatherHour {
  time: string;
  temperature: number;
  pressure: number;
  precipitationProbability: number;
  weatherCode: number;
  condition: WeatherCondition;
  isDay: boolean;
}

export interface WeatherDay {
  date: string;
  weatherCode: number;
  condition: WeatherCondition;
  temperatureMax: number;
  temperatureMin: number;
  precipitationProbability: number;
  windSpeedMax: number;
}

export interface LiveWeather {
  location: string;
  usingGps: boolean;
  /** Forecast for a point picked on the chart, not the boat. */
  pinned: boolean;
  latitude: number;
  longitude: number;
  updatedAt: number;
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  pressure: number;
  cloudCover: number;
  weatherCode: number;
  condition: WeatherCondition;
  conditionLabel: string;
  isDay: boolean;
  windSpeed: number;
  windDirection: number;
  windGust: number;
  hourly: WeatherHour[];
  daily: WeatherDay[];
}

export interface OpenMeteoResponse {
  latitude: number;
  longitude: number;
  current: {
    time: string;
    temperature_2m: number;
    apparent_temperature: number;
    relative_humidity_2m: number;
    pressure_msl: number;
    cloud_cover: number;
    weather_code: number;
    is_day: number;
    wind_speed_10m: number;
    wind_direction_10m: number;
    wind_gusts_10m: number;
  };
  hourly: {
    time: string[];
    temperature_2m: number[];
    pressure_msl: number[];
    precipitation_probability: number[];
    weather_code: number[];
    is_day: number[];
  };
  daily: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max: number[];
    wind_speed_10m_max: number[];
  };
}

export type WeatherForecastState = 'fresh' | 'cached' | 'stale' | 'unavailable';

export interface WeatherForecastResponse {
  state: Exclude<WeatherForecastState, 'unavailable'>;
  fetchedAt: string;
  ageSeconds: number;
  location: { latitude: number; longitude: number };
  data: OpenMeteoResponse;
}

/** One variable at a point from /api/marine/point or /route-weather; `unavailable` says why there is none. */
export type MarineSample =
  | { sample: { value: Record<string, number | null>; time: string; metadata: { provider: string; model: string } } }
  | { unavailable: true; message: string };

export interface MarinePoint {
  position: { latitude: number; longitude: number };
  time: string;
  wind: MarineSample;
  waves: MarineSample;
  currents: MarineSample;
}

/** Value of one component, or null when the variable or component has no data. */
export const marineValue = (sample: MarineSample | undefined, component: string): number | null =>
  sample && 'sample' in sample ? sample.sample.value[component] ?? null : null;

export interface WeatherResult {
  weather: LiveWeather | null;
  state: WeatherForecastState;
  fetchedAt: string | null;
  ageSeconds: number | null;
}

@Injectable({ providedIn: 'root' })
export class WeatherApiService {
  private readonly http = inject(HttpClient);
  private readonly env = inject(APP_ENVIRONMENT);
  private readonly store = inject(DatapointStoreService);
  private readonly refreshRequests = new Subject<void>();
  private readonly pinnedPoint = new BehaviorSubject<{ latitude: number; longitude: number } | null>(null);
  readonly pinnedPoint$ = this.pinnedPoint.asObservable();

  private readonly boatLocation$ = this.store.observe<unknown>(PATHS.navigation.position).pipe(
    map((point) => {
      if (point && isPositionValue(point.value)) {
        return {
          latitude: point.value.latitude,
          longitude: point.value.longitude,
          name: 'GPS position',
          usingGps: true,
        };
      }
      return { ...VIGO, usingGps: false };
    }),
    startWith({ ...VIGO, usingGps: false }),
  );

  private readonly location$ = combineLatest([this.boatLocation$, this.pinnedPoint]).pipe(
    map(([boat, pinned]) => pinned
      ? { ...pinned, name: 'Selected point', usingGps: false, pinned: true }
      : { ...boat, pinned: false }),
    distinctUntilChanged((a, b) =>
      a.usingGps === b.usingGps &&
      a.pinned === b.pinned &&
      Math.abs(a.latitude - b.latitude) < 0.02 &&
      Math.abs(a.longitude - b.longitude) < 0.02,
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly result$: Observable<WeatherResult> = this.location$.pipe(
    switchMap((location) => merge(
      timer(0, REFRESH_MS).pipe(map(() => false)),
      this.refreshRequests.pipe(map(() => true)),
    ).pipe(
      switchMap((refresh) => this.fetchWeather(location, refresh).pipe(
        catchError(() => of({
          weather: null,
          state: 'unavailable' as const,
          fetchedAt: null,
          ageSeconds: null,
        })),
      )),
    )),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** Wind, waves and currents now at the same location, from the chart engine's marine fields. */
  readonly marine$: Observable<MarinePoint | null> = this.location$.pipe(
    switchMap((location) => timer(0, REFRESH_MS).pipe(
      switchMap(() => this.http.get<MarinePoint>(`${this.baseUrl()}/api/marine/point`, {
        params: new HttpParams().set('lat', location.latitude).set('lon', location.longitude),
      }).pipe(catchError(() => of(null)))),
    )),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  readonly weather$ = this.result$.pipe(map((result) => result.weather));

  /** Forecast for a chart point instead of the boat; null goes back to the boat. */
  setPoint(point: { latitude: number; longitude: number } | null): void {
    this.pinnedPoint.next(point);
  }

  /** Marine samples at several points, each at its own time (route ETAs). */
  routeWeather(points: Array<{ latitude: number; longitude: number; time: string }>): Observable<MarinePoint[]> {
    return this.http.post<{ points: MarinePoint[] }>(`${this.baseUrl()}/api/marine/route-weather`, { points })
      .pipe(map((response) => response.points));
  }

  private baseUrl(): string {
    return this.env.chartEngineApiUrl.replace(/\/$/, '');
  }
  readonly state$ = this.result$.pipe(map((result) => result.state), distinctUntilChanged());

  refresh(): void {
    this.refreshRequests.next();
  }

  private fetchWeather(
    location: { latitude: number; longitude: number; name: string; usingGps: boolean; pinned: boolean },
    refresh: boolean,
  ): Observable<WeatherResult> {
    const params = new HttpParams()
      .set('latitude', location.latitude)
      .set('longitude', location.longitude)
      .set('refresh', refresh ? '1' : '0');

    return this.http.get<WeatherForecastResponse>(
      `${this.env.chartEngineApiUrl.replace(/\/$/, '')}/weather/forecast`,
      { params },
    ).pipe(
      map((forecastResponse) => {
        const response = forecastResponse.data;
        const hourly = response.hourly.time.map((time, index) => ({
          time,
          temperature: response.hourly.temperature_2m[index] ?? 0,
          pressure: response.hourly.pressure_msl[index] ?? 0,
          precipitationProbability: response.hourly.precipitation_probability[index] ?? 0,
          weatherCode: response.hourly.weather_code[index] ?? 0,
          condition: weatherCondition(response.hourly.weather_code[index] ?? 0),
          isDay: (response.hourly.is_day[index] ?? 1) === 1,
        }));
        const condition = weatherCondition(response.current.weather_code);
        const daily = response.daily.time.map((date, index) => ({
          date,
          weatherCode: response.daily.weather_code[index] ?? 0,
          condition: weatherCondition(response.daily.weather_code[index] ?? 0),
          temperatureMax: response.daily.temperature_2m_max[index] ?? 0,
          temperatureMin: response.daily.temperature_2m_min[index] ?? 0,
          precipitationProbability: response.daily.precipitation_probability_max[index] ?? 0,
          windSpeedMax: response.daily.wind_speed_10m_max[index] ?? 0,
        }));
        const weather: LiveWeather = {
          location: location.name,
          usingGps: location.usingGps,
          pinned: location.pinned,
          latitude: response.latitude,
          longitude: response.longitude,
          updatedAt: Date.parse(response.current.time),
          temperature: response.current.temperature_2m,
          apparentTemperature: response.current.apparent_temperature,
          humidity: response.current.relative_humidity_2m,
          pressure: response.current.pressure_msl,
          cloudCover: response.current.cloud_cover,
          weatherCode: response.current.weather_code,
          condition,
          conditionLabel: weatherLabel(response.current.weather_code),
          isDay: response.current.is_day === 1,
          windSpeed: response.current.wind_speed_10m,
          windDirection: response.current.wind_direction_10m,
          windGust: response.current.wind_gusts_10m,
          hourly,
          daily,
        };
        return {
          weather,
          state: forecastResponse.state,
          fetchedAt: forecastResponse.fetchedAt,
          ageSeconds: forecastResponse.ageSeconds,
        };
      }),
    );
  }
}

export function weatherCondition(code: number): WeatherCondition {
  if (code === 0) return 'clear';
  if (code <= 2) return 'partly-cloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 71 && code <= 77) return 'snow';
  if (code >= 95) return 'storm';
  return 'rain';
}

export function weatherLabel(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Rain showers';
  if (code >= 85 && code <= 86) return 'Snow showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Mixed weather';
}
