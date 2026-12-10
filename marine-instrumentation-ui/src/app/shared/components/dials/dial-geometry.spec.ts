import { bandArc, niceStep, polar } from './dial-geometry';

describe('dial geometry', () => {
  it('measures angles clockwise from the top', () => {
    expect(polar(90, 100).x).toBeCloseTo(220);
    expect(polar(90, 100).y).toBeCloseTo(120);
    expect(polar(180, 100).y).toBeCloseTo(220);
  });

  it('flags arcs over half a turn as large', () => {
    expect(bandArc(-135, 135)).toContain(' 0 1 1 ');
    expect(bandArc(0, 90)).toContain(' 0 0 1 ');
  });

  it.each([
    [15, 2],
    [40, 10],
    [4000, 1000],
    [6, 1],
    [120, 20],
    [7, 1],
  ])('splits a span of %s in round steps of %s', (span, step) => {
    expect(niceStep(span)).toBeCloseTo(step);
  });
});
