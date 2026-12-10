import { expect, test } from '@playwright/test';

// Acceptance test against the real stack, not mocks: Signal K plus the simulation bench running
// `full-sensor` (`npm run bench -- --scenario full-sensor --no-ui`). Skipped unless that run is active,
// unless OMI_E2E_REQUIRE_BENCH is set (CI), where a missing run fails instead.
const BENCH_RUNS = 'http://localhost:4100/api/v2/runs';

test.beforeEach(async ({ page, request }, testInfo) => {
  const runs: { scenarioId: string; status: string }[] = await request
    .get(BENCH_RUNS, { timeout: 2_000 })
    .then((response) => (response.ok() ? response.json() : []))
    .catch(() => []);
  const active = runs.some((run) => run.scenarioId === 'full-sensor' && run.status === 'running');
  test.skip(!process.env['OMI_E2E_REQUIRE_BENCH'] && !active, 'needs a full-sensor run: npm run bench -- --scenario full-sensor --no-ui');
  await page.addInitScript(
    ({ theme }) => {
      localStorage.setItem('omi-onboarding-completed', 'true');
      localStorage.setItem('omi-theme', theme);
    },
    { theme: testInfo.project.name.includes('day') ? 'day' : 'night' },
  );
});

test('every instrument tile shows a live value under full-sensor', async ({ page }) => {
  await page.goto('/instruments');
  const tiles = page.locator('app-instrument-tile');
  await expect(tiles.first()).toBeVisible({ timeout: 30_000 });

  // A tile without data renders "--"/"---" or has a stale or missing data-quality.
  const emptyTiles = () =>
    tiles.evaluateAll((elements) =>
      elements
        .filter(
          (element) =>
            element.querySelector('[data-quality="stale"], [data-quality="missing"]') !== null ||
            /(^|\s)-{2,3}(\s|$)/.test((element as HTMLElement).innerText),
        )
        .map((element) => (element as HTMLElement).innerText.split('\n')[0].trim()),
    );

  await expect.poll(emptyTiles, { timeout: 30_000, intervals: [1_000] }).toEqual([]);
  // The page names instruments without a sensor instead of drawing them: none may be left under full-sensor.
  await expect(page.getByText('No sensor:')).toHaveCount(0, { timeout: 10_000 });
  expect(await tiles.count()).toBeGreaterThan(50);
});
