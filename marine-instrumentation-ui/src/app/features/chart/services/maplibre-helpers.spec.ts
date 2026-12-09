import { describe, expect, it } from 'vitest';
import { VESSEL_LABEL_OFFSET_Y, estimateLabelWidth, stackLabelOffsets } from './maplibre-helpers';

describe('stackLabelOffsets', () => {
  const width = estimateLabelWidth('COG 060° · 5.3 kn');

  it('leaves labels that do not touch in their default place', () => {
    expect(stackLabelOffsets([{ x: 100, y: 100, width }, { x: 400, y: 100, width }])).toEqual([
      VESSEL_LABEL_OFFSET_Y,
      VESSEL_LABEL_OFFSET_Y,
    ]);
  });

  it('moves a label that would cover a higher-priority one', () => {
    const [first, second] = stackLabelOffsets([{ x: 100, y: 100, width }, { x: 110, y: 105, width }]);
    expect(first).toBe(VESSEL_LABEL_OFFSET_Y);
    expect(second).not.toBe(VESSEL_LABEL_OFFSET_Y);
    // The moved label's box (bottom = y + offset, 24px tall) no longer meets the first one.
    const firstTop = 100 + first! - 24;
    const firstBottom = 100 + first!;
    const secondTop = 105 + second! - 24;
    const secondBottom = 105 + second!;
    expect(secondBottom <= firstTop || secondTop >= firstBottom).toBe(true);
  });

  it('separates four labels stacked on the same point', () => {
    const offsets = stackLabelOffsets(Array.from({ length: 4 }, () => ({ x: 0, y: 0, width })));
    expect(new Set(offsets).size).toBe(4);
  });
});
