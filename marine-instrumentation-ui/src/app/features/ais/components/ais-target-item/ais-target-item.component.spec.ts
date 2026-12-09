import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AisTargetItemComponent } from './ais-target-item.component';

describe('AisTargetItemComponent keyboard access', () => {
  const render = (selected: boolean) => {
    const fixture = TestBed.createComponent(AisTargetItemComponent);
    fixture.componentRef.setInput('target', { mmsi: '224000001', name: 'TEST', latitude: 42.2, longitude: -8.7, lastUpdated: Date.now() });
    fixture.componentRef.setInput('selected', selected);
    fixture.detectChanges();
    const row = fixture.nativeElement.querySelector('.ais-item') as HTMLElement;
    let clicks = 0;
    fixture.componentInstance.clicked.subscribe(() => clicks++);
    return { row, clicks: () => clicks };
  };

  it('is a focusable button that reports its selection', () => {
    const { row } = render(true);
    expect(row.getAttribute('role')).toBe('button');
    expect(row.tabIndex).toBe(0);
    expect(row.getAttribute('aria-pressed')).toBe('true');
  });

  it('selects the target with Enter and with Space', () => {
    const { row, clicks } = render(false);
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(clicks()).toBe(2);
  });
});
