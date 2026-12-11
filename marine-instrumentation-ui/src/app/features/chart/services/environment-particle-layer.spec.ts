import { flowOf, particlePixelSpeed, particleTargetFor, shadeColor, waveVector } from './environment-particle-layer';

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

describe('Wave crests', () => {
  it('points each crest where the waves go, as long as they are high', () => {
    // A 2 m swell from the west travels east.
    const { u, v } = waveVector(2, 270);
    expect(u).toBeCloseTo(2);
    expect(v).toBeCloseTo(0);
    expect(waveVector(1, 0).v).toBeCloseTo(-1);
  });

  it('keeps a calm sea blue and warms only from a rough one', () => {
    const [r, , b] = shadeColor('waves', 0.6);
    expect(b).toBeGreaterThan(r);
    expect(shadeColor('waves', 5)[0]).toBeGreaterThan(shadeColor('waves', 5)[2]);
    expect(shadeColor('waves', -1)).toEqual(shadeColor('waves', 0));
    expect(shadeColor('waves', 40)).toEqual(shadeColor('waves', 6));
  });
});

describe('Value layers', () => {
  it('moves each value layer with the flow that carries it', () => {
    expect(flowOf('seaTemperature')).toBe('currents');
    expect(flowOf('airTemperature')).toBe('wind');
    expect(flowOf('pressure')).toBe('wind');
    expect(flowOf('waves')).toBe('waves');
    expect(particlePixelSpeed('clouds', 4)).toBe(particlePixelSpeed('wind', 4));
  });

  it('leaves dry and clear areas untinted, and tints the rest opaque', () => {
    expect(shadeColor('precipitation', 0)[3]).toBe(0);
    expect(shadeColor('clouds', 0)[3]).toBe(0);
    expect(shadeColor('precipitation', 3)[3]).toBe(255);
    // Air at 30 °C is warm, at 0 °C cold.
    expect(shadeColor('airTemperature', 30)[0]).toBeGreaterThan(shadeColor('airTemperature', 30)[2]);
    expect(shadeColor('airTemperature', 0)[2]).toBeGreaterThan(shadeColor('airTemperature', 0)[0]);
  });
});
