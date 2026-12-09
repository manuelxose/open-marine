import { Component, ChangeDetectionStrategy, Input, EventEmitter, Output, NgZone, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { BehaviorSubject, combineLatest, map, startWith } from 'rxjs';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import { PATHS } from '@omi/marine-data-contract';
import { HeadingPipe } from '../../shared/pipes/heading.pipe';
import { LatLonPipe } from '../../shared/pipes/lat-lon.pipe';
import { outsideZoneTicker } from '../../shared/rxjs/outside-zone-ticker';
import { ThemeMode, nextTheme } from '../../core/preferences/preferences.schema';

/** Staleness threshold in ms — data older than this is considered stale */
const STALE_THRESHOLD_MS = 10_000;

interface VesselDatum<T = number> {
  value: T;
  stale: boolean;
}

interface GlobalTopBarVm {
  sog: VesselDatum;
  cog: VesselDatum;
  hdg: VesselDatum;
  position: VesselDatum<{ lat: number; lon: number } | null>;
  utcTime: string;
  utcISO: string;
  connected: boolean;
  alarmCount: number;
  criticalCount: number;
  hasUnacknowledged: boolean;
  theme: ThemeMode;
  nextTheme: ThemeMode;
  isChartMode: boolean;
}

@Component({
  selector: 'app-top-bar',
  standalone: true,
  imports: [CommonModule, RouterModule, HeadingPipe, LatLonPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './top-bar.component.html',
  styles: [`
    :host { display: block; position: relative; z-index: var(--z-20); }

    .global-top-bar {
      display: grid;
      grid-template-columns: auto 1fr auto;
      align-items: center;
      height: 48px;
      padding: 0 var(--space-3);
      background: var(--gb-bg-bezel);
      border-bottom: 1px solid var(--gb-border-panel);
      position: relative;
      z-index: var(--z-20);
      user-select: none;
      gap: var(--space-4);
    }
    :is([data-theme="night"], [data-theme="dusk"]) .global-top-bar {
      box-shadow: 0 1px 0 var(--gb-border-panel), var(--shadow-md);
    }
    .global-top-bar[data-chart-mode="true"] {
      grid-template-columns: 48px 1fr auto;
    }

    .top-bar__left {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }

    .top-bar__brand {
      display: flex;
      align-items: center;
      gap: 8px;
      text-decoration: none;
    }
    .top-bar__menu-btn {
      width: 36px;
      height: 36px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--gb-bg-glass);
      border: 1px solid var(--gb-border-panel);
      border-radius: 8px;
      cursor: pointer;
      color: var(--gb-text-muted);
      padding: 0;
      transition: all 150ms ease;
    }
    .top-bar__menu-btn:hover {
      background: var(--gb-bg-glass-active);
      color: var(--gb-text-value);
      border-color: var(--gb-border-active);
    }

    .top-bar__brand:hover .top-bar__brand-text { color: var(--gb-text-value); }

    .top-bar__brand-text {
      font-family: 'Space Grotesk', sans-serif;
      font-size: 0.875rem;
      font-weight: 800;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: var(--gb-text-muted);
      transition: color 200ms ease;
    }

    .top-bar__vessel-data {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      overflow: hidden;
    }
    @media (max-width: 900px) {
      .top-bar__vessel-data .top-bar__position { display: none; }
    }
    @media (max-width: 640px) {
      .top-bar__vessel-data .top-bar__datum:nth-child(n+5) { display: none; }
    }

    .top-bar__datum {
      display: flex;
      align-items: baseline;
      gap: 3px;
      flex-shrink: 0;
      transition: opacity 300ms ease;
    }
    .top-bar__datum--stale { opacity: 0.45; }

    .top-bar__datum-label {
      font-family: 'Space Grotesk', sans-serif;
      font-size: 0.55rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.14em;
      color: var(--gb-text-muted);
      line-height: 1;
    }

    .top-bar__datum-value {
      font-family: 'JetBrains Mono', monospace;
      font-variant-numeric: tabular-nums;
      font-size: 0.9rem;
      font-weight: 500;
      color: var(--gb-text-value);
      line-height: 1;
    }

    .top-bar__datum-unit {
      font-family: 'Space Grotesk', sans-serif;
      font-size: 0.5rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.14em;
      color: var(--gb-text-muted);
      line-height: 1;
    }

    .top-bar__separator {
      width: 1px;
      height: 20px;
      background: var(--gb-border-panel);
      flex-shrink: 0;
      margin: 0 var(--space-1);
    }

    .top-bar__position {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .top-bar__coords {
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .top-bar__coords span {
      font-family: 'JetBrains Mono', monospace;
      font-variant-numeric: tabular-nums;
      font-size: 0.7rem;
      font-weight: 500;
      color: var(--gb-text-value);
      line-height: 1;
    }

    .top-bar__right {
      display: flex;
      align-items: center;
      gap: var(--space-3);
    }

    .top-bar__utc {
      font-family: 'JetBrains Mono', monospace;
      font-variant-numeric: tabular-nums;
      font-size: 0.75rem;
      font-weight: 500;
      color: var(--gb-text-muted);
      letter-spacing: 0.04em;
    }

    .top-bar__alarm-btn {
      position: relative;
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: transparent;
      border: none;
      border-radius: var(--radius-sm, 4px);
      cursor: pointer;
      color: var(--gb-text-muted);
      transition: all 150ms ease;
    }
    .top-bar__alarm-btn--active {
      color: var(--gb-data-stale);
      animation: gb-alarm-beat 1.2s ease-in-out infinite;
    }
    .top-bar__alarm-btn:hover {
      background: var(--gb-bg-glass-active);
      color: var(--gb-text-value);
    }

    .top-bar__alarm-badge {
      position: absolute;
      top: 2px;
      right: 2px;
      min-width: 14px;
      height: 14px;
      background: var(--gb-data-stale);
      color: var(--gb-text-on-fill);
      font-size: 0.55rem;
      font-weight: 700;
      border-radius: 7px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0 3px;
    }

    .top-bar__connection {
      display: flex;
      align-items: center;
      gap: 5px;
    }
    .connection-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
      transition: background-color 400ms ease, box-shadow 400ms ease;
    }
    .top-bar__connection--online .connection-dot {
      background: var(--gb-data-good);
      box-shadow: 0 0 5px var(--gb-connection-active);
    }
    .top-bar__connection--offline .connection-dot {
      background: var(--gb-data-stale);
      animation: gb-pulse-stale 1.5s ease-in-out infinite;
    }

    .top-bar__theme-btn {
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: transparent;
      border: 1px solid transparent;
      border-radius: var(--radius-sm, 4px);
      cursor: pointer;
      color: var(--gb-text-muted);
      transition: all 150ms ease;
    }
    .top-bar__theme-btn:hover {
      background: var(--gb-bg-glass-active);
      border-color: var(--gb-border-panel);
      color: var(--gb-text-value);
    }

    @keyframes gb-alarm-beat {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.08); }
    }
    @keyframes gb-pulse-stale {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.4; }
    }

    @media (max-width: 768px) {
      .top-bar__utc { display: none; }
    }
  `]
})
export class TopBarComponent {
  private readonly store = inject(DatapointStoreService);
  private readonly zone = inject(NgZone);

  private readonly connected$ = new BehaviorSubject<boolean>(false);
  private readonly theme$ = new BehaviorSubject<ThemeMode>('night');
  private readonly alarmCount$ = new BehaviorSubject<number>(0);
  private readonly criticalCount$ = new BehaviorSubject<number>(0);
  private readonly hasUnacknowledged$ = new BehaviorSubject<boolean>(false);
  private readonly chartMode$ = new BehaviorSubject<boolean>(false);

  @Input() set connected(value: boolean) { this.connected$.next(Boolean(value)); }
  @Input() set theme(value: ThemeMode | null) { this.theme$.next(value ?? 'night'); }
  @Input() set alarmCount(value: number | null | undefined) { this.alarmCount$.next(this.sanitizeCount(value)); }
  @Input() set criticalCount(value: number | null | undefined) { this.criticalCount$.next(this.sanitizeCount(value)); }
  @Input() set hasUnacknowledged(value: boolean | null | undefined) { this.hasUnacknowledged$.next(Boolean(value)); }
  @Input() set chartMode(value: boolean | null) { this.chartMode$.next(Boolean(value)); }

  @Output() toggleTheme = new EventEmitter<void>();
  @Output() openAlarms = new EventEmitter<void>();
  @Output() toggleNav = new EventEmitter<void>();

  // Vessel data from DatapointStoreService
  private readonly sog$ = this.store.observe<number>(PATHS.navigation.speedOverGround);
  private readonly cog$ = this.store.observe<number>(PATHS.navigation.courseOverGroundTrue);
  private readonly hdg$ = this.store.observe<number>(PATHS.navigation.headingTrue);
  private readonly pos$ = this.store.observe<{ latitude: number; longitude: number }>(PATHS.navigation.position);

  readonly clock$ = outsideZoneTicker(this.zone, 1000).pipe(map(() => {
    const iso = new Date().toISOString();
    return { time: iso.substring(11, 19), iso };
  }));

  readonly vm$ = combineLatest([
    this.connected$,
    this.theme$,
    this.alarmCount$,
    this.criticalCount$,
    this.hasUnacknowledged$,
    this.chartMode$,
    this.clock$,
    this.sog$.pipe(startWith(undefined)),
    this.cog$.pipe(startWith(undefined)),
    this.hdg$.pipe(startWith(undefined)),
    this.pos$.pipe(startWith(undefined)),
  ]).pipe(
    map(([connected, theme, alarmCount, criticalCount, hasUnack, chartMode, clock, sog, cog, hdg, pos]) => {
      const now = Date.now();
      const isStale = (dp: { timestamp: number } | undefined): boolean =>
        !dp || (now - dp.timestamp > STALE_THRESHOLD_MS);

      // SOG comes in m/s from Signal K, convert to knots for display
      const sogKts = sog?.value != null ? sog.value * 1.94384 : 0;
      const posCoords = pos?.value
        ? { lat: (pos.value as any).latitude ?? (pos.value as any).lat, lon: (pos.value as any).longitude ?? (pos.value as any).lon }
        : null;

      return {
        sog: { value: sogKts, stale: isStale(sog) },
        cog: { value: cog?.value ?? 0, stale: isStale(cog) },
        hdg: { value: hdg?.value ?? 0, stale: isStale(hdg) },
        position: { value: posCoords, stale: isStale(pos) },
        utcTime: clock.time,
        utcISO: clock.iso,
        connected,
        alarmCount: Math.max(0, alarmCount),
        criticalCount: Math.max(0, criticalCount),
        hasUnacknowledged: hasUnack,
        theme,
        nextTheme: nextTheme(theme),
        isChartMode: chartMode,
      } satisfies GlobalTopBarVm;
    })
  );

  private sanitizeCount(value: number | null | undefined): number {
    if (value === null || value === undefined || !Number.isFinite(value)) return 0;
    return Math.max(0, Math.floor(value));
  }
}
