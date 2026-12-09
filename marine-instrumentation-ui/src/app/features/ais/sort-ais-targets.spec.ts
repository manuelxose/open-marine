import type { AisTarget } from '../../core/models/ais.model';
import { sortAisTargets } from './sort-ais-targets';

const target = (mmsi: string, name: string, lat: number, cpa?: number, isDangerous = false) =>
  ({ mmsi, name, latitude: lat, longitude: 0, cpa, isDangerous }) as AisTarget;

describe('sortAisTargets', () => {
  const near = target('1', 'Charlie', 0.01, 0.5);
  const far = target('2', 'Alpha', 0.1, 0.2);
  const danger = target('3', 'Bravo', 0.5, 2, true);
  const order = (sortBy: 'distance' | 'cpa' | 'name', own: { lat: number; lon: number } | null = { lat: 0, lon: 0 }) =>
    sortAisTargets([far, danger, near], sortBy, own).map((t) => t.mmsi);

  it('puts dangerous targets first, then sorts by the chosen key', () => {
    expect(order('distance')).toEqual(['3', '1', '2']);
    expect(order('cpa')).toEqual(['3', '2', '1']);
    expect(order('name')).toEqual(['3', '2', '1']);
  });

  it('keeps input order for distance when there is no own position', () => {
    expect(order('distance', null)).toEqual(['3', '2', '1']);
  });
});
