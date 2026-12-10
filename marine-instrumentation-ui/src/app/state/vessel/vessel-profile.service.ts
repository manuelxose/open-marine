import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject } from 'rxjs';

export interface VesselProfile {
  name: string;
  mmsi: string;
  callsign: string;
  vesselType: string;
  length: number;
  beam: number;
  draft: number;
  /** K in leeway = K · heel / speed², for boats without a leeway sensor. 0 turns the estimate off. */
  leewayFactor: number;
  safetyColor: string;
}

const DEFAULT_VESSEL_PROFILE: VesselProfile = {
  name: '',
  mmsi: '',
  callsign: '',
  vesselType: 'sailboat',
  length: 0,
  beam: 0,
  draft: 0,
  leewayFactor: 0,
  safetyColor: '#00ff88',
};

const STORAGE_KEY = 'omi-vessel-profile';

@Injectable({ providedIn: 'root' })
export class VesselProfileService {
  private platformId = inject(PLATFORM_ID);

  private readonly _profile = new BehaviorSubject<VesselProfile>(DEFAULT_VESSEL_PROFILE);
  readonly profile$ = this._profile.asObservable();

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as Partial<VesselProfile>;
          this._profile.next({ ...DEFAULT_VESSEL_PROFILE, ...parsed });
        } catch {
          // ignore corrupt data
        }
      }

      this._profile.subscribe((profile) => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
      });
    }
  }

  get snapshot(): VesselProfile {
    return this._profile.value;
  }

  update(partial: Partial<VesselProfile>): void {
    this._profile.next({ ...this._profile.value, ...partial });
  }

  reset(): void {
    this._profile.next(DEFAULT_VESSEL_PROFILE);
  }
}
