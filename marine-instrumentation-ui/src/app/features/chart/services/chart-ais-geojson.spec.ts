import { AisNavStatus, type AisTarget } from '../../../core/models/ais.model';
import type { ChartSettings } from '../../../state/chart/chart-settings.service';
import { mapAisTargetToVesselTypeFilter } from '../../../core/models/chart-vessel-types';
import { isTargetExpired, resolveNavStatus } from './chart-facade-helpers';
import { buildAisTargetsGeoJson, isTargetHiddenByStatus } from './chart-ais-geojson';

const target = (overrides: Partial<AisTarget>): AisTarget =>
  ({ mmsi: '1', latitude: 43, longitude: -8, lastUpdated: Date.now(), ...overrides }) as AisTarget;

describe('AIS map helpers', () => {
  it('expires a target once it is older than the removal window', () => {
    const now = 10 * 60_000;
    expect(isTargetExpired(target({ lastUpdated: now - 8 * 60_000 }), 9, now)).toBe(false);
    expect(isTargetExpired(target({ lastUpdated: now - 9 * 60_000 }), 9, now)).toBe(true);
  });

  it('maps numeric and textual navigation statuses', () => {
    expect(resolveNavStatus(5)).toBe(AisNavStatus.Moored);
    expect(resolveNavStatus('not-a-status')).toBeNull();
  });

  it('hides moored targets only when asked to', () => {
    const moored = target({ state: AisNavStatus.Moored });
    expect(isTargetHiddenByStatus(moored, true, false)).toBe(true);
    expect(isTargetHiddenByStatus(moored, false, true)).toBe(false);
  });

  it('skips expired targets and targets without a valid position', () => {
    const settings = {
      visibleVesselTypes: [mapAisTargetToVesselTypeFilter(undefined, undefined)],
      aisRemoveAfterMinutes: 9,
      aisInactiveAfterMinutes: 6,
      hideMooredTargets: false,
      hideAnchoredTargets: false,
    } as unknown as ChartSettings;
    const targets = new Map<string, AisTarget>([
      ['1', target({ mmsi: '1', lastUpdated: 0 })],
      ['2', target({ mmsi: '2', latitude: Number.NaN })],
      ['3', target({ mmsi: '3' })],
    ]);
    const result = buildAisTargetsGeoJson(targets, settings);
    expect(result.features.map((f) => f.properties?.['mmsi'])).toEqual(['3']);
  });
});
