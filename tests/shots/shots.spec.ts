import { test, expect } from '@playwright/test';

// Saves screenshots of the game at the desktop sizes we support, to
// screenshots/<w>x<h>.png, and checks that the game view is never wider than
// 16:9 and stays inside the window. Run with `npm run shots`.
const SIZES = [
  { width: 1280, height: 720 },
  { width: 2560, height: 1080 },
  { width: 3440, height: 1440 },
  { width: 1024, height: 600 },
];

for (const size of SIZES) {
  test(`game view at ${size.width}x${size.height}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize(size);
    await page.goto('/');
    // intro (2 s) + spawn rise (0.8 s) + a moment of the fight
    await page.waitForTimeout(4500);

    const view = await page.locator('canvas.game-view').boundingBox();
    expect(view).not.toBeNull();
    const v = view!;
    expect(v.width / v.height).toBeLessThanOrEqual(16 / 9 + 0.01);
    expect(v.x).toBeGreaterThanOrEqual(0);
    expect(v.y).toBeGreaterThanOrEqual(0);
    expect(v.x + v.width).toBeLessThanOrEqual(size.width + 0.5);
    expect(v.y + v.height).toBeLessThanOrEqual(size.height + 0.5);
    // the WebGL view is really drawing (no "needs WebGL" fallback note)
    await expect(page.getByText('needs WebGL')).toHaveCount(0);

    await page.screenshot({ path: `screenshots/${size.width}x${size.height}.png` });
    expect(errors).toEqual([]);
  });
}

test('every enemy kind (showcase)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?showcase');
  await page.waitForTimeout(2200);
  await page.screenshot({ path: 'screenshots/showcase-1280x720.png' });
});

test('enemies rising in (spawning state)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?showcase=spawning');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'screenshots/spawning-1280x720.png' });
});

test('resizing mid-fight keeps the view at most 16:9 and on screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.waitForTimeout(1000);
  for (const size of [{ width: 3440, height: 1440 }, { width: 1024, height: 600 }, { width: 1600, height: 500 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(400);
    const v = (await page.locator('canvas.game-view').boundingBox())!;
    expect(v.width / v.height).toBeLessThanOrEqual(16 / 9 + 0.01);
    expect(v.x + v.width).toBeLessThanOrEqual(size.width + 0.5);
    expect(v.y + v.height).toBeLessThanOrEqual(size.height + 0.5);
  }
  await page.screenshot({ path: 'screenshots/resized-1600x500.png' });
});
