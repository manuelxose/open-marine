/** Geometry shared by the dials: a 240 x 240 view box, band radius 104, labels at radius 80. */
export const DIAL_CENTER = 120;
export const BAND_RADIUS = 104;
const LABEL_RADIUS = 80;

export interface DialTick {
  angle: number;
  major: boolean;
}

export interface DialLabel {
  text: string;
  angle: number;
  x: number;
  y: number;
}

/** Point at `angle` degrees clockwise from the top. */
export function polar(angle: number, radius: number): { x: number; y: number } {
  const rad = (angle * Math.PI) / 180;
  return { x: DIAL_CENTER + radius * Math.sin(rad), y: DIAL_CENTER - radius * Math.cos(rad) };
}

export function dialLabel(text: string, angle: number): DialLabel {
  return { text, angle, ...polar(angle, LABEL_RADIUS) };
}

/** SVG arc along the band, clockwise from `start` to `end` (degrees from the top). */
export function bandArc(start: number, end: number): string {
  const a = polar(start, BAND_RADIUS);
  const b = polar(end, BAND_RADIUS);
  const point = ({ x, y }: { x: number; y: number }) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  return `M ${point(a)} A ${BAND_RADIUS} ${BAND_RADIUS} 0 ${end - start > 180 ? 1 : 0} 1 ${point(b)}`;
}

/** Full-circle graduation every 10 degrees, major every 30. */
export const CIRCLE_TICKS: readonly DialTick[] = Array.from({ length: 36 }, (_, i) => ({
  angle: i * 10,
  major: i % 3 === 0,
}));

/** A round step (1, 2 or 5 times a power of ten) that splits `span` into four to ten parts. */
export function niceStep(span: number): number {
  const power = 10 ** Math.floor(Math.log10(span / 4));
  return ([5, 2, 1].find((m) => span / (m * power) >= 4) ?? 1) * power;
}
