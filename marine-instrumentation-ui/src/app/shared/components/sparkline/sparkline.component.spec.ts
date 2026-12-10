import { SimpleChange } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { SparklineComponent } from './sparkline.component';

const series = (values: number[]) => values.map((value, i) => ({ timestamp: i, value }));

function render(setup: (c: SparklineComponent) => void): SparklineComponent {
  const component = TestBed.runInInjectionContext(() => new SparklineComponent());
  component.width = 100;
  component.height = 100;
  setup(component);
  component.ngOnChanges({ data: new SimpleChange(null, component.data, true) });
  return component;
}

const ys = (c: SparklineComponent) => c.points.split(' ').map((p) => Number(p.split(',')[1]));

describe('SparklineComponent (svg)', () => {
  it('keeps jitter small when a minimum relative span is set', () => {
    const jitter = [10, 10.1, 9.9, 10];
    const raw = ys(render((c) => (c.data = series(jitter))));
    const calm = ys(render((c) => ((c.data = series(jitter)), (c.minRelativeSpan = 0.5))));
    const spread = (v: number[]) => Math.max(...v) - Math.min(...v);
    expect(spread(raw)).toBeGreaterThan(90);
    expect(spread(calm)).toBeLessThan(5);
  });

  it('draws larger values lower when inverted (sounder profile)', () => {
    const [shallow = NaN, deep = NaN] = ys(render((c) => ((c.data = series([5, 20])), (c.invert = true))));
    expect(deep).toBeGreaterThan(shallow);
  });

  it('omits a threshold that falls outside the visible scale', () => {
    expect(render((c) => ((c.data = series([18, 22])), (c.threshold = 3))).thresholdY).toBeNull();
    expect(render((c) => ((c.data = series([2, 6])), (c.threshold = 3))).thresholdY).not.toBeNull();
  });
});
