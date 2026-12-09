import { haversineDistanceMeters } from '../../core/calculations/navigation';
import type { AisTarget } from '../../core/models/ais.model';

export type AisSortBy = 'distance' | 'cpa' | 'name';

/** One ordering for every AIS list (Vessels page, chart panel): dangerous targets first, then by `sortBy`. */
export function sortAisTargets(
  targets: Iterable<AisTarget>,
  sortBy: AisSortBy,
  ownShip: { lat: number; lon: number } | null,
): AisTarget[] {
  const distance = (t: AisTarget): number =>
    ownShip ? haversineDistanceMeters(ownShip, { lat: t.latitude, lon: t.longitude }) : Number.POSITIVE_INFINITY;
  const cpa = (t: AisTarget): number => (typeof t.cpa === 'number' ? t.cpa : Number.POSITIVE_INFINITY);

  return [...targets].sort((a, b) => {
    if (a.isDangerous !== b.isDangerous) return a.isDangerous ? -1 : 1;
    if (sortBy === 'name') return (a.name ?? a.mmsi).localeCompare(b.name ?? b.mmsi);
    if (sortBy === 'cpa') return cpa(a) - cpa(b);
    return distance(a) - distance(b);
  });
}
