import { test, expect } from '@playwright/test';

// Link rework, Task 5: the depth meter, tier names and debug depth tools.
// `LINKHUD_TAG=before` was run on the build before the change; the default tag is `after`.
// Files: screenshots/link-hud-<tag>-<what>-<w>x<h>.png
const TAG = process.env.LINKHUD_TAG || 'after';
const SIZES = [
  { width: 1280, height: 720 },
  { width: 2560, height: 1080 },
  { width: 3440, height: 1440 },
  { width: 1024, height: 600 },
];

for (const size of SIZES) {
  test(`link hud ${TAG}: fight view and debug panel at ${size.width}x${size.height}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize(size);
    await page.goto('/?showcase=encounter4&hp=70&link=75&holdLink');
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `screenshots/link-hud-${TAG}-fight-${size.width}x${size.height}.png` });

    await page.mouse.click(size.width / 2, size.height / 2);
    await page.keyboard.press('Control+Shift+KeyD');
    const panel = page.locator('.debug');
    await expect(panel).toBeVisible();
    await page.waitForTimeout(400);
    const b = (await panel.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(size.width);
    expect(b.y + b.height).toBeLessThanOrEqual(size.height);
    await page.screenshot({ path: `screenshots/link-hud-${TAG}-debug-${size.width}x${size.height}.png` });
    expect(errors).toEqual([]);
  });
}
