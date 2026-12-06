import { test, expect } from '@playwright/test';

// Link rework, Task 6: the UI polish pass. A busy fight at a deep link, a relic
// guard, and the debug panel, at the four desktop sizes we check, plus the four
// tiers side by side at 1280x720. `LINKPOLISH_TAG=before` was run on the build
// before the change; the default tag is `after`.
// Files: screenshots/link-polish-<tag>-<what>-<w>x<h>.png
const TAG = process.env.LINKPOLISH_TAG || 'after';
const SIZES = [
  { width: 1280, height: 720 },
  { width: 2560, height: 1080 },
  { width: 3440, height: 1440 },
  { width: 1024, height: 600 },
];
type Tether = { log: { time: number; type: string }[]; state: { time: number; link: { tier: number } } };
const tierNow = (page: import('@playwright/test').Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __tether: Tether }).__tether.state.link.tier);
const shot = (what: string, size: { width: number; height: number }): string =>
  `screenshots/link-polish-${TAG}-${what}-${size.width}x${size.height}.png`;

function watchErrors(page: import('@playwright/test').Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

for (const size of SIZES) {
  test(`link polish ${TAG}: deep-link fight and debug panel at ${size.width}x${size.height}`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize(size);
    await page.goto('/?showcase=encounter4&hp=70&link=95&holdLink');
    await page.waitForTimeout(2500);
    expect(await tierNow(page)).toBe(3);
    await page.screenshot({ path: shot('fight', size) });

    await page.mouse.click(size.width / 2, size.height / 2);
    await page.keyboard.press('Control+Shift+KeyD');
    const panel = page.locator('.debug');
    await expect(panel).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot('debug', size) });
    if (TAG === 'after') {
      // the panel stays on screen and covers no other panel or HUD box
      const b = (await panel.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(size.width);
      expect(b.y + b.height).toBeLessThanOrEqual(size.height);
      const covered = await page.evaluate(() => {
        const d = document.querySelector('.debug')!.getBoundingClientRect();
        const hit: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>(".side-panel[data-wide='true'] .side__inner, .hud__phase, .hud__meters, .hud__wave, .version-badge")) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
          if (r.left < d.right - 1 && r.right > d.left + 1 && r.top < d.bottom - 1 && r.bottom > d.top + 1) hit.push(el.className);
        }
        return hit;
      });
      expect(covered).toEqual([]);
    }
    expect(errors).toEqual([]);
  });

  test(`link polish ${TAG}: relic guard at ${size.width}x${size.height}`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize(size);
    await page.goto('/?showcase&link=95&holdLink&freezeOn=relicGuard&fxHold=0.16');
    await page.waitForFunction(() => (window as unknown as { __tether: Tether }).__tether.log.some((e) => e.type === 'relicGuard'), undefined, {
      timeout: 60_000,
    });
    await page.waitForTimeout(700);
    await page.screenshot({ path: shot('guard', size) });
    expect(errors).toEqual([]);
  });
}

// the four tiers on the replica, same frame: each must look different from the last
for (const [tier, depth] of [[0, 20], [1, 45], [2, 75], [3, 95]] as const) {
  test(`link polish ${TAG}: tier ${tier} on the replica at 1280x720`, async ({ page }) => {
    const errors = watchErrors(page);
    const size = { width: 1280, height: 720 };
    await page.setViewportSize(size);
    await page.goto(`/?showcase&link=${depth}&holdLink&freezeAt=1.2`);
    await page.waitForFunction(() => (window as unknown as { __tether: Tether }).__tether.state.time >= 1.19);
    await page.waitForTimeout(700);
    expect(await tierNow(page)).toBe(tier);
    await page.screenshot({ path: shot(`tier${tier}`, size) });
    expect(errors).toEqual([]);
  });
}
