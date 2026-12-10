import { Component, ChangeDetectionStrategy, Input, EventEmitter, Output, NgZone, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { BehaviorSubject, combineLatest, map, startWith } from 'rxjs';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import { PATHS } from '@omi/marine-data-contract';
import { BrandLogoComponent } from '../../shared/components/brand-logo/brand-logo.component';
import { HeadingPipe } from '../../shared/pipes/heading.pipe';
import { LatLonPipe } from '../../shared/pipes/lat-lon.pipe';
import { outsideZoneTicker } from '../../shared/rxjs/outside-zone-ticker';
import { ThemeMode, nextTheme } from '../../core/preferences/preferences.schema';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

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
  imports: [CommonModule, RouterModule, HeadingPipe, LatLonPipe, BrandLogoComponent, TranslatePipe],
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
      border-bottom: 1px solid var(--gb-hairline);
      position: relative;
      z-index: var(--z-20);
      user-select: none;
      gap: var(--space-4);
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

    .top-bar__brand:focus-visible {
      outline: 2px solid var(--gb-needle-secondary);
      outline-offset: 2px;
    }
    /* 32px is the smallest height the full logo allows; its clear space is part of the drawing. */
    .top-bar__logo { height: 32px; margin-left: -8px; }
    .top-bar__symbol { display: none; height: 24px; }
    @media (max-width: 900px) {
      .top-bar__logo { display: none; }
      .top-bar__symbol { display: inline-flex; }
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
      gap: 5px;
      flex-shrink: 0;
      transition: opacity 300ms ease;
    }
    .top-bar__datum--stale { opacity: 0.45; }

    .top-bar__datum-label {
      font-family: 'Space Grotesk', sans-serif;
      font-size: 0.75rem;
      color: var(--gb-text-unit);
      line-height: 1;
    }

    .top-bar__datum-value {
      font-family: 'JetBrains Mono', monospace;
      font-variant-numeric: tabular-nums;
      font-size: 0.9375rem;
      font-weight: 500;
      color: var(--gb-text-value);
      line-height: 1;
    }

    .top-bar__datum-unit {
      font-family: 'Space Grotesk', sans-serif;
      font-size: 0.75rem;
      color: var(--gb-text-muted);
      line-height: 1;
    }

    .top-bar__separator {
      width: 1px;
      height: 20px;
      background: var(--gb-hairline);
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
      font-size: 0.75rem;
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
      font-size: 0.8125rem;
      font-weight: 500;
      color: var(--gb-text-unit);
    }

    .top-bar__alarm-btn {
      display: flex;
      align-items: center;
      gap: var(--space-1);
      height: 32px;
      padding: 0 var(--space-2);
      border: 1px solid currentColor;
      border-radius: var(--radius-md, 8px);
      background: transparent;
      cursor: pointer;
      color: var(--gb-data-warn);
      transition: background-color 150ms ease;
    }
    .top-bar__alarm-btn[data-tone='alarm'] {
      color: var(--gb-alarm-emergency-border);
      background: var(--gb-alarm-emergency-bg);
    }
    .top-bar__alarm-btn:hover {
      background: var(--gb-bg-glass-active);
    }
    .top-bar__alarm-btn:focus-visible {
      outline: 2px solid var(--gb-needle-secondary);
      outline-offset: 2px;
    }

    .top-bar__alarm-badge {
      font-family: var(--font-mono);
      font-size: 0.8125rem;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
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
    }
    .top-bar__connection--online .connection-dot {
      background: var(--gb-data-good);
    }
    .top-bar__connection--offline .connection-dot {
      background: var(--gb-data-stale);
    }

    .top-bar__theme-btn {
      width: 44px;
      height: 44px;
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
