import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  BehaviorSubject,
  combineLatest,
  map,
  shareReplay,
  Observable,
  distinctUntilChanged,
} from 'rxjs';
import { DatapointStoreService } from '../../state/datapoints/datapoint-store.service';
import { PATHS } from '@omi/marine-data-contract';
import { KNOTS_PER_MPS } from '../../core/calculations/navigation';
import { PolarDiagram, interpolatePolar, getOptimalTwa, parsePolarCSV } from './utils/polar-parser';
import { LanguageService } from '../../core/services/language.service';

// ── Types ─────────────────────────────────────────────────────────────

/** Speeds in knots, angles in degrees. */
export interface PerformanceState {
  hasPolar: boolean;
  sow: number | null;
  twa: number | null;
  tws: number | null;
  vmgUpwind: number | null;
  vmgDownwind: number | null;
  currentVmg: number | null;
  targetTwa: number | null;
  polarTarget: number | null; // target SOW from polar
  polarRatio: number | null; // % of polar achieved
  recommendation: string | null; // "Bear away 5°", etc.
}

const POLAR_STORAGE_KEY = 'omi-polar-diagram';

// ── Service ───────────────────────────────────────────────────────────

@Injectable({ providedIn: 'root' })
export class PerformanceService {
  private readonly language = inject(LanguageService);
  private platformId = inject(PLATFORM_ID);

  private readonly store = inject(DatapointStoreService);
  private readonly _polar = new BehaviorSubject<PolarDiagram | null>(null);

  readonly polar$ = this._polar.asObservable();
  readonly hasPolar$ = this._polar.pipe(map((p) => p !== null));

  private readonly sow$ = this.store.observe<number>(PATHS.navigation.speedThroughWater);
  private readonly twa$ = this.store.observe<number>(PATHS.environment.wind.angleTrueWater);
  private readonly tws$ = this.store.observe<number>(PATHS.environment.wind.speedTrue);

  readonly performance$: Observable<PerformanceState> = combineLatest([
    this.sow$,
    this.twa$,
    this.tws$,
    this._polar,
  ]).pipe(
    map(([sowDp, twaDp, twsDp, polar]) => {
      // Signal K publishes m/s and radians; the polar table is in knots and degrees.
      const sow = this.scaled(sowDp?.value, KNOTS_PER_MPS);
      const twa = this.scaled(twaDp?.value, 180 / Math.PI);
      const tws = this.scaled(twsDp?.value, KNOTS_PER_MPS);

      // Basic VMG calculation (no polar needed)
      const currentVmg =
        sow !== null && twa !== null ? sow * Math.cos((twa * Math.PI) / 180) : null;

      if (!polar || tws === null || twa === null) {
        return {
          hasPolar: polar !== null,
          sow,
          twa,
          tws,
          vmgUpwind: null,
          vmgDownwind: null,
          currentVmg,
          targetTwa: null,
          polarTarget: null,
          polarRatio: null,
          recommendation: null,
        };
      }

      // Polar-based calculations
      const polarTarget = interpolatePolar(polar, tws, twa);
      const polarRatio = sow !== null && polarTarget > 0 ? (sow / polarTarget) * 100 : null;

      const isUpwind = Math.abs(twa) < 90;
      const optimalTwa = getOptimalTwa(polar, tws, isUpwind ? 'upwind' : 'downwind');
      const bestVmg = (mode: 'upwind' | 'downwind') => {
        const angle = getOptimalTwa(polar, tws, mode);
        return Math.abs(interpolatePolar(polar, tws, angle) * Math.cos((angle * Math.PI) / 180));
      };

      // Recommendation
      let recommendation: string | null = null;
      if (twa !== null) {
        const diff = optimalTwa - Math.abs(twa);
        if (Math.abs(diff) > 2) {
          recommendation =
            diff > 0 ? this.language.translate('Bear away {n}°', { n: Math.round(diff) }) : this.language.translate('Head up {n}°', { n: Math.round(Math.abs(diff)) });
        }
      }

      return {
        hasPolar: true,
        sow,
        twa,
        tws,
        vmgUpwind: bestVmg('upwind'),
        vmgDownwind: bestVmg('downwind'),
        currentVmg,
        targetTwa: optimalTwa,
        polarTarget,
        polarRatio,
        recommendation,
      };
    }),
    distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      this.restorePolar();
    }
  }

  get snapshot(): PolarDiagram | null {
    return this._polar.value;
  }

  setPolar(polar: PolarDiagram): void {
    this._polar.next(polar);
    this.persistPolar(polar);
  }

  /** Parses a CSV/.pol file and makes it the boat's polar; throws with the parser's reason. */
  async importFile(file: File): Promise<PolarDiagram> {
    const polar = parsePolarCSV(await file.text(), file.name.replace(/\.[^.]+$/, ''));
    this.setPolar(polar);
    return polar;
  }

  clearPolar(): void {
    this._polar.next(null);
    if (isPlatformBrowser(this.platformId)) {
      localStorage.removeItem(POLAR_STORAGE_KEY);
    }
  }

  private restorePolar(): void {
    try {
      const raw = localStorage.getItem(POLAR_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as PolarDiagram;
      if (parsed && Array.isArray(parsed.twaValues) && Array.isArray(parsed.twsValues)) {
        this._polar.next(parsed);
      }
    } catch {
      /* ignore */
    }
  }

  private persistPolar(polar: PolarDiagram): void {
    try {
      if (isPlatformBrowser(this.platformId)) {
        localStorage.setItem(POLAR_STORAGE_KEY, JSON.stringify(polar));
      }
    } catch {
      /* ignore */
    }
  }

  private scaled(value: unknown, factor: number): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value * factor : null;
  }
}
