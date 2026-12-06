import { test, expect } from '@playwright/test';

// Replica look, Task 2: the replica model in a fight at Tier 0 and Tier 3, and
// during a relic guard. `REPLICA_TAG=before` was run on the build before the
// change (the capsule); the default tag is `after`.
// Files: screenshots/replica-game-<tag>-<what>-<w>x<h>.png
const TAG = process.env.REPLICA_TAG || 'after';
const SIZES = [
  { width: 1280, height: 720 },
  { width: 2560, height: 1440 },
];
type Tether = { log: { time: number; type: string }[]; state: { link: { tier: number } } };
const shot = (what: string, size: { width: number; height: number }): string =>
  `screenshots/replica-game-${TAG}-${what}-${size.width}x${size.height}.png`;

function watchErrors(page: import('@playwright/test').Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** The replica model has loaded (the capsule build before the change has no such flag). */
async function replicaReady(page: import('@playwright/test').Page): Promise<void> {
  if (TAG === 'before') return;
  await page.waitForFunction(() => document.body.dataset.replica === 'ready', undefined, { timeout: 30_000 });
}

for (const size of SIZES) {
  for (const [what, link, tier] of [
    ['tier0', 10, 0],
    ['tier3', 95, 3],
  ] as const) {
    test(`replica ${TAG}: fight at ${what}, ${size.width}x${size.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.setViewportSize(size);
      await page.goto(`/?showcase=encounter4&hp=70&link=${link}&holdLink`);
      await replicaReady(page);
      await page.waitForTimeout(2500);
      expect(await page.evaluate(() => (window as unknown as { __tether: Tether }).__tether.state.link.tier)).toBe(tier);
      await page.screenshot({ path: shot(what, size) });
      expect(errors).toEqual([]);
    });
  }

  test(`replica ${TAG}: relic guard, ${size.width}x${size.height}`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize(size);
    await page.goto('/?showcase&link=95&holdLink&freezeOn=relicGuard&fxHold=0.16');
    await replicaReady(page);
    await page.waitForFunction(() => (window as unknown as { __tether: Tether }).__tether.log.some((e) => e.type === 'relicGuard'), undefined, {
      timeout: 60_000,
    });
    await page.waitForTimeout(700);
    await page.screenshot({ path: shot('guard', size) });
    expect(errors).toEqual([]);
  });
}
