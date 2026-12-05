import { test, expect } from '@playwright/test';

// UI polish pass (Milestone 1, Task 12): the same frames before and after, at the
// four desktop sizes we support. `POLISH_TAG=before npm run shots` was run on the
// build before the pass; the default tag is `after`.
// Files: screenshots/polish-<tag>-<what>-<w>x<h>.png
const TAG = process.env.POLISH_TAG || 'after';
const SIZES = [
  { width: 1280, height: 720 },
  { width: 2560, height: 1080 },
  { width: 3440, height: 1440 },
  { width: 1024, height: 600 },
];
const shot = (what: string, s: { width: number; height: number }): string => `screenshots/polish-${TAG}-${what}-${s.width}x${s.height}.png`;

/** Every listed element that is on screen lies fully inside the window. */
async function expectInside(page: import('@playwright/test').Page, sels: string[], size: { width: number; height: number }): Promise<void> {
  for (const sel of sels) {
    for (const el of await page.locator(sel).all()) {
      const b = await el.boundingBox();
      if (!b || b.width === 0) continue;
      expect(b.x, sel).toBeGreaterThanOrEqual(-0.5);
      expect(b.y, sel).toBeGreaterThanOrEqual(-0.5);
      expect(b.x + b.width, sel).toBeLessThanOrEqual(size.width + 0.5);
      expect(b.y + b.height, sel).toBeLessThanOrEqual(size.height + 0.5);
    }
  }
}

for (const size of SIZES) {
  test(`polish ${TAG}: title at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await page.waitForTimeout(900);
    await expectInside(page, ['.menu__card', '.menu__logo', '.btn'], size);
    await page.screenshot({ path: shot('title', size) });
  });

  test(`polish ${TAG}: mid-fight at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?showcase=encounter4&hp=62&link=58&freezeAt=3.45');
    await page.waitForTimeout(4200);
    await expectInside(page, ['.hud__meters', '.hud__wave', '.hud__phase', '.comms', '.side__inner--info'], size);
    await page.screenshot({ path: shot('fight', size) });
  });
}

test(`polish ${TAG}: low link at 1280x720`, async ({ page }) => {
  const size = { width: 1280, height: 720 };
  await page.setViewportSize(size);
  await page.goto('/?showcase=lowlink');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: shot('lowlink', size) });
});

test(`polish ${TAG}: save code page fits at 1024x600`, async ({ page }) => {
  const size = { width: 1024, height: 600 };
  await page.setViewportSize(size);
  await page.goto('/');
  await page.getByText('Click to start').click();
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Export / import save' }).click();
  await page.getByRole('textbox', { name: 'Save code to load' }).fill('this is not a save code');
  await page.getByRole('button', { name: 'Load code' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot('savecode', size) });
  if (TAG !== 'before') {
    // nothing is cut off: the card does not need to scroll, and every control is inside the window
    const card = page.locator('.menu__card');
    expect(await card.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await expectInside(page, ['.menu__card', '.menu__card .btn', '.menu__code', '.menu__hint'], size);
  }
});

for (const size of [{ width: 1024, height: 600 }, { width: 1280, height: 720 }]) {
  test(`polish ${TAG}: debug panel open at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?showcase=encounter4&hp=62&link=58&freezeAt=3.45');
    await page.waitForTimeout(2500);
    await page.keyboard.press('Control+Shift+KeyD');
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot('debug', size) });
    if (TAG !== 'before') {
      // the panel leaves the phase-step box and the version badge in view
      const panel = (await page.locator('.debug').boundingBox())!;
      for (const sel of ['.hud__phase', '.version-badge']) {
        const b = (await page.locator(sel).boundingBox())!;
        const overlap = b.x < panel.x + panel.width && b.x + b.width > panel.x && b.y < panel.y + panel.height && b.y + b.height > panel.y;
        expect(overlap, `${sel} is under the debug panel`).toBe(false);
      }
      await expectInside(page, ['.debug'], size);
    }
  });
}

// ---- after only: the new cues, and the fits that had to be checked ----
if (TAG !== 'before') {
  type Live = { __tether: { state: any } };

  test('polish: reinforcements notice, then wave cleared with the health given back', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const size = { width: 1280, height: 720 };
    await page.setViewportSize(size);
    await page.goto('/?showcase=encounter4&hp=62&link=58');
    await page.waitForTimeout(2500);
    // the first group falls: the second walks in and the HUD says so
    await page.evaluate(() => {
      for (const e of (window as unknown as Live).__tether.state.enemies) e.state = 'dead';
    });
    await expect(page.locator('.hud__toast')).toHaveText('REINFORCEMENTS · GROUP 2 / 5');
    await expect(page.locator('.hud__pip--on')).toHaveCount(2);
    await page.waitForTimeout(350);
    await page.screenshot({ path: shot('reinforcements', size) });
    // every group gone: the wave clears and 30 health comes back
    await page.evaluate(() => {
      const st = (window as unknown as Live).__tether.state;
      st.encounter.reinforced = 99;
      for (const e of st.enemies) e.state = 'dead';
    });
    await expect(page.locator('.hud__toast')).toHaveText('WAVE CLEARED · +30 HP');
    await expect(page.locator('.meter__delta')).toHaveText('+30');
    await page.waitForTimeout(350);
    await page.screenshot({ path: shot('cleared', size) });
    await expectInside(page, ['.hud__toast', '.meter__delta'], size);
    expect(errors).toEqual([]);
  });

  test('polish: the low-link switch is one sharp beat', async ({ page }) => {
    const size = { width: 1280, height: 720 };
    await page.setViewportSize(size);
    await page.goto('/?showcase&link=60');
    await page.waitForTimeout(1500);
    await expect(page.locator('.hud__warn')).toBeHidden();
    await page.evaluate(() => {
      (window as unknown as Live).__tether.state.link.value = 8;
    });
    await expect(page.locator('.hud__warn')).toBeVisible();
    await expect(page.locator('.hud')).toHaveAttribute('data-low', 'true');
    await page.screenshot({ path: shot('lowlink-switch', size) });
  });

  test('polish: pause menu (with Reduce flashing) fits at 1024x600', async ({ page }) => {
    const size = { width: 1024, height: 600 };
    await page.setViewportSize(size);
    await page.goto('/');
    await page.getByText('Click to start').click();
    await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    const toggle = page.getByRole('button', { name: /Reduce flashing/ });
    await expect(toggle).toHaveText('Reduce flashing: Off');
    await toggle.click();
    await expect(toggle).toHaveText('Reduce flashing: On');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tether.save') ?? '{}'))).toMatchObject({ saveVersion: 2, settings: { reduceFlashing: true } });
    await expect(page.locator('#app')).toHaveAttribute('data-calm', 'true');
    await page.waitForTimeout(200);
    await page.screenshot({ path: shot('pause', size) });
    const card = page.locator('.menu__card');
    expect(await card.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await expectInside(page, ['.menu__card', '.menu__card .btn', '.menu__info'], size);
  });

  test('polish: pull-away with Reduce flashing on holds steady', async ({ page }) => {
    const size = { width: 1280, height: 720 };
    await page.setViewportSize(size);
    await page.addInitScript(() => {
      localStorage.setItem('tether.save', JSON.stringify({ saveVersion: 2, settings: { reduceFlashing: true }, best: { clears: 3, fastestClear: 412 } }));
    });
    await page.goto('/?showcase=pullaway');
    await page.waitForTimeout(2500);
    // the edge glow sits at one level instead of pulsing
    const levels: string[] = [];
    for (let i = 0; i < 6; i++) {
      levels.push(await page.evaluate(() => (document.querySelector('.fx-overlay')!.children[2] as HTMLElement).style.opacity));
      await page.waitForTimeout(150);
    }
    expect(new Set(levels).size).toBe(1);
    expect(Number(levels[0])).toBeGreaterThan(0);
    await page.screenshot({ path: shot('pullaway-calm', size) });
  });

  test('polish: title shows the best clear from the save', async ({ page }) => {
    const size = { width: 1280, height: 720 };
    await page.setViewportSize(size);
    await page.addInitScript(() => {
      localStorage.setItem('tether.save', JSON.stringify({ saveVersion: 1, settings: { penalty: 'drift', volume: 0.7, shake: true }, best: { clears: 3, fastestClear: 412 } }));
    });
    await page.goto('/');
    await page.waitForTimeout(2200);
    await expect(page.locator('.menu__best')).toHaveText('Best clear 6:52 · 3 clears');
    await page.screenshot({ path: shot('title-best', size) });
  });
}
