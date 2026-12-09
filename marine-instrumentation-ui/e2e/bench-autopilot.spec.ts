import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

// Against the real sim autopilot started by `npm run bench -- --no-ui`. Skipped when it is down,
// unless OMI_E2E_REQUIRE_BENCH is set (CI), where a missing autopilot fails instead.
const AUTOPILOT_URL = 'http://127.0.0.1:3990/';

/** The token the bench gave the autopilot: AP_API_TOKEN, else the persisted .omi-bench-token. */
const benchToken = (): string => {
  if (process.env['AP_API_TOKEN']) return process.env['AP_API_TOKEN'];
  try {
    return readFileSync(join(__dirname, '..', '..', '.omi-bench-token'), 'utf8').trim();
  } catch {
    return '';
  }
};

test.beforeEach(async ({ page, request }) => {
  const up = await request
    .get(AUTOPILOT_URL, { timeout: 2_000 })
    .then((response) => response.ok())
    .catch(() => false);
  test.skip(!process.env['OMI_E2E_REQUIRE_BENCH'] && !up, 'needs the sim autopilot: npm run bench -- --no-ui');
  await page.addInitScript(() => localStorage.setItem('omi-onboarding-completed', 'true'));
});

test('a command without the token is refused and says so', async ({ page }) => {
  await page.goto('/autopilot');
  await page.locator('.engage-btn').click();
  await expect(page.locator('.ap-command-error')).toBeVisible();
  await expect(page.locator('.ap-status')).not.toHaveClass(/engaged/);
});

test('engage and standby round-trip through the autopilot and Signal K', async ({ page }) => {
  const token = benchToken();
  test.skip(!token, 'no bench token (AP_API_TOKEN or .omi-bench-token)');
  await page.addInitScript((value) => localStorage.setItem('omi-autopilot:token', value), token);
  await page.goto('/autopilot');

  const status = page.locator('.ap-status');
  await expect(status).not.toHaveClass(/engaged/, { timeout: 15_000 });
  await page.locator('.engage-btn').click();
  await expect(status).toHaveClass(/engaged/, { timeout: 15_000 });
  await page.locator('.engage-btn').click();
  await expect(status).not.toHaveClass(/engaged/, { timeout: 15_000 });
  await expect(page.locator('.ap-command-error')).toHaveCount(0);
});
