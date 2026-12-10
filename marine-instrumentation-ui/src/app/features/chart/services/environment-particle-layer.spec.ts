import { particlePixelSpeed, particleTargetFor } from './environment-particle-layer';

describe('Environment particle density', () => {
  it('uses a substantially denser current grid while respecting the frame cap', () => {
    const area = 1440 * 900;
    const wind = particleTargetFor('wind', area, 4);
    const currents = particleTargetFor('currents', area, 4);

    expect(currents).toBeGreaterThan(wind * 2);
    expect(currents).toBeLessThanOrEqual(2400);
  });

  it('keeps a useful current grid on low-memory bridge hardware', () => {
    expect(particleTargetFor('currents', 1024 * 768, 2)).toBeGreaterThanOrEqual(360);
  });

  it('moves a weak coastal current far enough on screen to be seen', () => {
    // 0.07 m/s is the Ría de Vigo on a quiet day: it has to cross several pixels per second.
    expect(particlePixelSpeed('currents', 0.07)).toBeGreaterThan(10);
    expect(particlePixelSpeed('currents', 1.5)).toBeGreaterThan(particlePixelSpeed('currents', 0.07));
    expect(particlePixelSpeed('wind', 25)).toBeLessThan(120);
    expect(particlePixelSpeed('wind', 0)).toBe(0);
  });
});
