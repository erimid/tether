import { test, expect } from '@playwright/test';

// Link rework, Task 4: how the depth tiers, the relic's guard and its
// counter-strike look. The same frames before and after the change, at a
// standard and an ultrawide desktop size. `LINKFX_TAG=before` was run on the
// build before the change; the default tag is `after`.
// Files: screenshots/link-fx-<tag>-<what>-<w>x<h>.png
const TAG = process.env.LINKFX_TAG || 'after';
const SIZES = [
  { width: 1280, height: 720 },
  { width: 2560, height: 1080 },
];
type Tether = { log: { time: number; type: string }[]; state: { time: number; link: { tier: number } } };
const tether = (page: import('@playwright/test').Page): Promise<Tether> =>
  page.evaluate(() => {
    const t = (window as unknown as { __tether: Tether }).__tether;
    return { log: t.log, state: { time: t.state.time, link: { tier: t.state.link.tier } } };
  });

// One of each enemy kind around the replica (god mode on). `holdLink` keeps the depth where the shot wants it.
const FRAMES: { what: string; url: string; tier: number; event?: string }[] = [
  { what: 'tier0', url: '/?showcase&link=20&holdLink&freezeAt=1.2', tier: 0 },
  { what: 'tier2', url: '/?showcase&link=75&holdLink&freezeAt=1.2', tier: 2 },
  // Tier 3: the sim freezes on the step the relic acts; the effects run on a moment, then hold
  { what: 'tier3-guard', url: '/?showcase&link=95&holdLink&freezeOn=relicGuard&fxHold=0.16', tier: 3, event: 'relicGuard' },
  { what: 'counter', url: '/?showcase&link=95&holdLink&freezeOn=relicCounter&fxHold=0.07', tier: 3, event: 'relicCounter' },
];

for (const size of SIZES) {
  for (const f of FRAMES) {
    test(`link fx ${TAG}: ${f.what} at ${size.width}x${size.height}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setViewportSize(size);
      await page.goto(f.url);
      if (f.event) {
        const type = f.event;
        await page.waitForFunction((t) => (window as unknown as { __tether: Tether }).__tether.log.some((e) => e.type === t), type, { timeout: 60_000 });
      } else {
        await page.waitForFunction(() => (window as unknown as { __tether: Tether }).__tether.state.time >= 1.19);
      }
      await page.waitForTimeout(700);
      expect((await tether(page)).state.link.tier).toBe(f.tier);
      await page.screenshot({ path: `screenshots/link-fx-${TAG}-${f.what}-${size.width}x${size.height}.png` });
      expect(errors).toEqual([]);
    });
  }
}
