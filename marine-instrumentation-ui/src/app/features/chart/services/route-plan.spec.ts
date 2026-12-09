import { describe, expect, it } from 'vitest';
import { legWeather, planRouteLegs, routeWeatherKey } from './route-plan';

const now = Date.parse('2026-12-10T06:00:00Z');
// Two 6 NM legs due north (0.1° of latitude each).
const route = [{ lat: 42, lon: -9 }, { lat: 42.1, lon: -9 }, { lat: 42.2, lon: -9 }];

describe('planRouteLegs', () => {
  it('uses the planned speed when stopped and samples each leg at its middle', () => {
    const plan = planRouteLegs(route, 0, { speedKn: 6, departure: null }, now);
    expect(plan.speedKnots).toBe(6);
    expect(plan.legs).toHaveLength(2);
    expect(plan.legs[0]!.distanceNm).toBeCloseTo(6, 0);
    expect(plan.legs[0]!.midMs - now).toBeCloseTo(plan.legs[0]!.distanceNm / 6 / 2 * 3_600_000, -3);
    expect(plan.legs[1]!.etaMs - now).toBeCloseTo((plan.legs[0]!.distanceNm + plan.legs[1]!.distanceNm) / 6 * 3_600_000, -3);
    expect(plan.legs[0]!.mid).toEqual({ lat: 42.05, lon: -9 });
  });

  it('uses SOG when under way, and a future departure with the planned speed', () => {
    expect(planRouteLegs(route, 8, { speedKn: 5, departure: null }, now)).toMatchObject({ speedKnots: 8, usingSog: true });
    const later = planRouteLegs(route, 8, { speedKn: 5, departure: '2026-12-10T09:00:00Z' }, now);
    expect(later.speedKnots).toBe(5);
    expect(later.startMs).toBe(Date.parse('2026-12-10T09:00:00Z'));
    // A departure already past means "leave now".
    expect(planRouteLegs(route, 0, { speedKn: 5, departure: '2026-12-09T09:00:00Z' }, now).startMs).toBe(now);
  });

  it('keys requests by route and quarter-hour leg times', () => {
    const a = planRouteLegs(route, 0, { speedKn: 6, departure: null }, now);
    const b = planRouteLegs(route, 0, { speedKn: 6, departure: null }, now + 60_000);
    const c = planRouteLegs(route, 0, { speedKn: 3, departure: null }, now);
    expect(routeWeatherKey(route, a.legs)).toBe(routeWeatherKey(route, b.legs));
    expect(routeWeatherKey(route, a.legs)).not.toBe(routeWeatherKey(route, c.legs));
  });
});

describe('legWeather', () => {
  it('converts wind to knots and keeps missing variables as null', () => {
    const weather = legWeather({
      position: { latitude: 42, longitude: -9 },
      time: '2026-12-10T07:00:00.000Z',
      wind: { sample: { value: { speed: 10, directionFrom: 300, gust: null }, time: '', metadata: { provider: 'p', model: 'm' } } },
      waves: { unavailable: true, message: 'no coverage' },
      currents: { unavailable: true, message: 'no coverage' },
    });
    expect(weather.windKnots).toBeCloseTo(19.44, 2);
    expect(weather.windFrom).toBe(300);
    expect(weather.gustKnots).toBeNull();
    expect(weather.waveHeightM).toBeNull();
  });
});
