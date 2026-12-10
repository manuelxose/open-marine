import { expect, test } from '@playwright/test';

test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  hasTouch: true,
  isMobile: true,
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('omi-onboarding-completed', 'true');
    localStorage.setItem('omi-theme', 'night');
  });
});

test('keeps both chart control rails inside a phone viewport', async ({ page }) => {
  await page.goto('/chart');
  await expect(page.locator('.chart-page')).toBeVisible();
  const measure = () => page.evaluate(() => {
    const rect = (selector: string) =>
      document.querySelector<HTMLElement>(selector)?.getBoundingClientRect().toJSON();
    const controls = document.querySelector<HTMLElement>('app-map-controls .map-controls');
    const topBar = document.querySelector<HTMLElement>('.chart-top-bar');
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      page: rect('.chart-page'),
      // The alarm banner (e.g. no GPS on the bench) takes its own strip below the chart.
      banner: document.querySelector<HTMLElement>('.alarm-banner')?.getBoundingClientRect().height ?? 0,
      controls: rect('.chart-zone--top-left'),
      viewRail: rect('.chart-zone--right'),
      controlsDirection: controls ? getComputedStyle(controls).flexDirection : null,
      topBarOverflow: topBar ? topBar.scrollWidth - topBar.clientWidth : null,
    };
  });
  // Panels slide in: wait until they have arrived instead of measuring mid-animation (live data keeps
  // short transitions running, so "no animations" never happens on the bench).
  await expect.poll(async () => (await measure()).controls?.left ?? -1).toBeGreaterThanOrEqual(0);
  const layout = await measure();

  expect(layout.controlsDirection).toBe('row');
  expect((layout.page?.height ?? 0) + layout.banner).toBeCloseTo(layout.viewport.height, 0);
  expect(layout.controls?.left).toBeGreaterThanOrEqual(0);
  expect(layout.controls?.right).toBeLessThanOrEqual(layout.viewport.width);
  expect(layout.viewRail?.left).toBeGreaterThanOrEqual(0);
  expect(layout.viewRail?.right).toBeLessThanOrEqual(layout.viewport.width);
  expect(layout.viewRail?.bottom).toBeLessThanOrEqual(layout.viewport.height);
  expect(layout.topBarOverflow).toBeLessThanOrEqual(1);
});
