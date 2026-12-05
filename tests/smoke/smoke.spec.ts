import { test, expect } from '@playwright/test';

// Loads the built game in a headless browser and fails on any console error
// or uncaught page error. Also checks that the version badge is on screen.
test('game loads with no console errors and shows the version', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  await page.goto('/');
  await page.waitForTimeout(3000);

  expect(errors).toEqual([]);
  await expect(page.getByText('v0.1.0')).toBeVisible();
});
