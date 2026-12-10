import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {
  EMPTY,
  Observable,
  TimeoutError,
  catchError,
  concatMap,
  defaultIfEmpty,
  defer,
  from,
  ignoreElements,
  map,
  of,
  tap,
  throwError,
  timeout,
} from 'rxjs';
import { APP_ENVIRONMENT, AppEnvironment } from '../../../core/config/app-environment.token';
import { EnvironmentStateService } from '../../../core/services/environment-state.service';
import { ResourceMap, ResourceType } from './resource.models';

const CACHE_PREFIX = 'omi-signalk-resources:';
const PENDING_PREFIX = 'omi-signalk-resources-pending:';
const REQUEST_TIMEOUT_MS = 5_000;
const RETRY_INTERVAL_MS = 15_000;
/** Types every Signal K v2 server stores; tracks need an extra provider, so they may stay on the device. */
const SYNCED_TYPES: ResourceType[] = ['waypoints', 'routes'];
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type PendingOps = Record<string, 'put' | 'delete'>;

/** Signal K only accepts UUID v4 ids. crypto.randomUUID is missing on plain-http LAN pages. */
export function newResourceId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Signal K v2 resources with an offline queue: while the server cannot be reached, writes are kept
 * on this device and replayed later. A write the server refuses is an error, never a local success.
 */
@Injectable({
  providedIn: 'root',
})
export class SignalKResourcesService implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly bootEnv = inject<AppEnvironment>(APP_ENVIRONMENT);
  private readonly envState = inject(EnvironmentStateService);

  private readonly pendingOps = signal<Partial<Record<ResourceType, PendingOps>>>({});
  /** Waypoint and route changes the server does not have yet. */
  readonly pendingCount = computed(() =>
    SYNCED_TYPES.reduce((sum, type) => sum + Object.keys(this.pendingOps()[type] ?? {}).length, 0),
  );

  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** After a failed connection, writes go straight to the queue for a while instead of waiting each for the timeout. */
  private offlineUntil = 0;

  constructor() {
    for (const type of [...SYNCED_TYPES, 'tracks'] as ResourceType[]) {
      const pending = this.read<'put' | 'delete'>(PENDING_PREFIX, type);
      this.pendingOps.update((all) => ({ ...all, [type]: pending }));
      this.adoptLegacyLocalIds(type);
    }
    this.scheduleRetry();
  }

  ngOnDestroy(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }

  /** Sends queued changes, then reads the collection. Without a server, the last known copy. */
  getResources<T>(type: ResourceType): Observable<ResourceMap<T>> {
    return this.flush(type).pipe(
      concatMap(() => this.request(() => this.http.get<ResourceMap<T>>(this.url(type)))),
      map((remote) => {
        const merged: ResourceMap<T> = { ...remote };
        const local = this.read<T>(CACHE_PREFIX, type);
        for (const [id, op] of Object.entries(this.pending(type))) {
          if (op === 'delete') delete merged[id];
          else if (local[id]) merged[id] = local[id];
        }
        this.write(CACHE_PREFIX, type, merged);
        return merged;
      }),
      catchError((err) => {
        console.warn(`Signal K ${type} unavailable; showing the copy on this device.`, this.describe(err));
        return of(this.read<T>(CACHE_PREFIX, type));
      }),
    );
  }

  createResource<T>(type: ResourceType, data: T): Observable<{ id: string }> {
    return defer(() => {
      const id = newResourceId();
      return this.setResource(type, id, data).pipe(map(() => ({ id })));
    });
  }

  setResource<T>(type: ResourceType, id: string, data: T): Observable<void> {
    return this.request(() => this.http.put(this.url(type, id), data)).pipe(
      tap(() => {
        this.cache(type, id, data);
        this.setPending(type, id, null);
      }),
      map(() => undefined),
      catchError((err) => {
        if (!this.isUnavailable(err) || !this.cache(type, id, data)) return throwError(() => err);
        this.setPending(type, id, 'put');
        return of(undefined);
      }),
    );
  }

  deleteResource(type: ResourceType, id: string): Observable<void> {
    return this.request(() => this.http.delete(this.url(type, id))).pipe(
      // 404: the server does not have it, which is what was asked for.
      catchError((err) => (this.status(err) === 404 ? of(null) : throwError(() => err))),
      tap(() => {
        this.cache(type, id, null);
        this.setPending(type, id, null);
      }),
      map(() => undefined),
      catchError((err) => {
        if (!this.isUnavailable(err) || !this.cache(type, id, null)) return throwError(() => err);
        this.setPending(type, id, 'delete');
        return of(undefined);
      }),
    );
  }

  /** Replays queued changes in order. Emits once when done; what could not be sent stays queued. */
  flush(type: ResourceType): Observable<void> {
    return defer(() => {
      this.offlineUntil = 0;
      return from(Object.entries(this.pending(type)));
    }).pipe(
      concatMap(([id, op]) => {
        const data = this.read<unknown>(CACHE_PREFIX, type)[id];
        const sent = JSON.stringify(data);
        return this.request<unknown>(() => op === 'delete'
          ? this.http.delete(this.url(type, id))
          : this.http.put(this.url(type, id), data),
        ).pipe(
          catchError((err) => (op === 'delete' && this.status(err) === 404 ? of(null) : throwError(() => err))),
          tap(() => {
            // Changed again while this was in flight: keep it queued.
            const current = this.read<unknown>(CACHE_PREFIX, type)[id];
            if (this.pending(type)[id] === op && JSON.stringify(current) === sent) this.setPending(type, id, null);
          }),
          catchError((err) => {
            if (this.isUnavailable(err)) return throwError(() => err);
            console.error(`Signal K refused the queued change to ${type}/${id}; it stays on this device.`, this.describe(err));
            return EMPTY;
          }),
        );
      }),
      catchError(() => EMPTY),
      ignoreElements(),
      defaultIfEmpty(undefined),
    );
  }

  private request<T>(send: () => Observable<T>): Observable<T> {
    return defer(() => Date.now() < this.offlineUntil ? throwError(() => ({ status: 0 })) : send().pipe(
      timeout(REQUEST_TIMEOUT_MS),
      tap({
        error: (err) => {
          if (this.isUnavailable(err) && this.status(err) !== 404) this.offlineUntil = Date.now() + RETRY_INTERVAL_MS;
        },
      }),
    ));
  }

  private url(type: ResourceType, id?: string): string {
    // The host can change after boot (auto-detection), so it is resolved per request.
    const base = (this.envState.snapshot ?? this.bootEnv).signalKBaseUrl.replace(/\/(v\d+(\/api)?\/?)?$/, '');
    return `${base}/v2/api/resources/${type}${id ? `/${encodeURIComponent(id)}` : ''}`;
  }

  private pending(type: ResourceType): PendingOps {
    return this.pendingOps()[type] ?? {};
  }

  private setPending(type: ResourceType, id: string, op: 'put' | 'delete' | null): void {
    if (!op && !(id in this.pending(type))) return;
    const next = { ...this.pending(type) };
    if (op) next[id] = op;
    else delete next[id];
    this.pendingOps.update((all) => ({ ...all, [type]: next }));
    this.write(PENDING_PREFIX, type, next);
    if (op) this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (this.retryTimer || this.pendingCount() === 0) return;
    this.retryTimer = setTimeout(() => {
      from(SYNCED_TYPES).pipe(concatMap((type) => this.flush(type))).subscribe({
        complete: () => {
          this.retryTimer = null;
          this.scheduleRetry();
        },
      });
    }, RETRY_INTERVAL_MS);
  }

  /** Earlier versions gave offline resources `local-…` ids, which Signal K rejects. */
  private adoptLegacyLocalIds(type: ResourceType): void {
    const resources = this.read<unknown>(CACHE_PREFIX, type);
    const prefix = `local-${type}-`;
    for (const [legacyId, data] of Object.entries(resources).filter(([id]) => id.startsWith(prefix))) {
      const suffix = legacyId.slice(prefix.length);
      const id = UUID_V4.test(suffix) ? suffix : newResourceId();
      if (!this.cache(type, id, data)) return;
      this.setPending(type, id, 'put');
      this.cache(type, legacyId, null);
    }
  }

  /** False when the device could not store it. */
  private cache<T>(type: ResourceType, id: string, data: T | null): boolean {
    const resources = this.read<T>(CACHE_PREFIX, type);
    if (data === null) delete resources[id];
    else resources[id] = data;
    return this.write(CACHE_PREFIX, type, resources);
  }

  private read<T>(prefix: string, type: ResourceType): ResourceMap<T> {
    try {
      const parsed = JSON.parse(localStorage.getItem(prefix + type) ?? '{}') as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as ResourceMap<T>) : {};
    } catch {
      return {};
    }
  }

  private write<T>(prefix: string, type: ResourceType, value: ResourceMap<T>): boolean {
    try {
      localStorage.setItem(prefix + type, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  /** No server, a gateway in front of a stopped one, or no provider for this type (404). */
  private isUnavailable(err: unknown): boolean {
    return err instanceof TimeoutError || [0, 404, 502, 503, 504].includes(this.status(err) ?? -1);
  }

  private status(err: unknown): number | undefined {
    return (err as { status?: number } | null)?.status;
  }

  private describe(err: unknown): string {
    const e = err as { status?: number; error?: { message?: string }; message?: string } | null;
    return e?.error?.message ?? e?.message ?? `HTTP ${e?.status ?? '?'}`;
  }
}
