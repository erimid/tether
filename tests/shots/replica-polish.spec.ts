import { test, expect, type Browser, type Page } from '@playwright/test';

// Replica look, Task 7 (feel and UI polish): before and after shots.
// `POLISH_TAG=before` was run on the build before the change; the default tag is `after`.
// Files: screenshots/replica-polish/<tag>-<what>.png
const TAG = process.env.POLISH_TAG || 'after';
const out = (what: string): string => `screenshots/replica-polish/${TAG}-${what}.png`;
type Tether = { log: { time: number; type: string }[]; state: { link: { tier: number }; player: { pos: { x: number; z: number } } } };
const tether = (page: Page): Promise<Tether> => page.evaluate(() => (window as unknown as { __tether: Tether }).__tether);
const logged = (page: Page, type: string, n = 1): Promise<unknown> =>
  page.waitForFunction(([t, k]) => (window as unknown as { __tether: Tether }).__tether.log.filter((e) => e.type === t).length >= (k as number), [type, n] as const, {
    timeout: 60_000,
  });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function open(browser: Browser, url: string, scale = 2, size = { width: 1280, height: 720 }): Promise<{ page: Page; errors: string[]; close: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(url);
  await page.waitForFunction(() => document.body.dataset.replica === 'ready', undefined, { timeout: 30_000 });
  return { page, errors, close: () => ctx.close() };
}

async function centre(page: Page): Promise<{ x: number; y: number }> {
  const v = (await page.locator('canvas.game-view').boundingBox())!;
  return { x: v.x + v.width / 2, y: v.y + v.height / 2 };
}

/** Lays pictures side by side, each with a caption, and saves the strip. */
async function strip(browser: Browser, cells: { png: Buffer; caption: string }[], path: string, cellWidth = 380): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width: 2600, height: 900 } });
  const page = await ctx.newPage();
  const html = cells
    .map((c) => `<figure><img src="data:image/png;base64,${c.png.toString('base64')}"><figcaption>${c.caption}</figcaption></figure>`)
    .join('');
  await page.setContent(
    `<style>body{margin:0;background:#0b0e14;color:#c8d2e1;font:16px system-ui}#s{display:flex;gap:4px;padding:4px;width:max-content}figure{margin:0;position:relative}img{display:block;width:${cellWidth}px}figcaption{position:absolute;left:8px;top:6px;text-shadow:0 0 4px #000}</style><div id="s">${html}</div>`,
  );
  await page.locator('#s').screenshot({ path });
  await ctx.close();
}

// the fight at the shipped camera size, shallow and Resonant: does the replica read against the floor?
for (const [what, link] of [
  ['tier0', 10],
  ['tier3', 95],
] as const) {
  test(`polish ${TAG}: fight at ${what}`, async ({ browser }) => {
    const { page, errors, close } = await open(browser, `/?showcase=encounter4&hp=70&link=${link}&holdLink`, 1);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: out(`fight-${what}`) });
    expect(errors).toEqual([]);
    await close();
  });
}

// a glance at the closer camera Eric is weighing (15% closer): nothing may break there
test(`polish ${TAG}: fight at tier3, closer camera`, async ({ browser }) => {
  const { page, errors, close } = await open(browser, '/?showcase=encounter4&closer&hp=70&link=95&holdLink', 1);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: out('fight-tier3-closer') });
  expect(errors).toEqual([]);
  await close();
});

// the suit lights at each tier, next to the HUD's link meter (same hue family: the player's cool white)
test(`polish ${TAG}: suit lights by tier`, async ({ browser }) => {
  test.setTimeout(240_000);
  const cells: { png: Buffer; caption: string }[] = [];
  for (const [tier, link] of [10, 40, 70, 95].entries()) {
    const { page, errors, close } = await open(browser, `/?showcase&empty&hp=100&link=${link}&holdLink`, 3);
    await page.waitForTimeout(2600);
    expect((await tether(page)).state.link.tier).toBe(tier);
    const c = await centre(page);
    const body = await page.screenshot({ clip: { x: c.x - 70, y: c.y - 30, width: 140, height: 130 } });
    const hud = await page.locator('.meter--link').screenshot();
    cells.push({ png: body, caption: `Tier ${tier}` }, { png: hud, caption: '' });
    expect(errors).toEqual([]);
    await close();
  }
  await strip(browser, cells, out('lights-by-tier'), 300);
});

// the relic's violet flash on the suit against the white flash of being hurt
test(`polish ${TAG}: relic flash and hurt flash`, async ({ browser }) => {
  test.setTimeout(240_000);
  const cells: { png: Buffer; caption: string }[] = [];
  for (const [caption, url, ev] of [
    ['relic guard', '/?showcase&link=95&holdLink&freezeOn=relicGuard&fxHold=0.05', 'relicGuard'],
    ['hurt', '/?showcase&mortal&link=10&holdLink&freezeOn=playerHurt&fxHold=0.05', 'playerHurt'],
  ] as const) {
    const { page, errors, close } = await open(browser, url, 3);
    await logged(page, ev);
    await page.waitForTimeout(700);
    const p = (await tether(page)).state.player.pos;
    // the replica may have been pushed off its spawn: find it from the floor position (iso: 1 unit is about 37 px across at 1280)
    const c = await centre(page);
    const sx = c.x + (p.x - 8 - (p.z - 6)) * 32;
    const sy = c.y + (p.x - 8 + (p.z - 6)) * 18.5;
    cells.push({ png: await page.screenshot({ clip: { x: sx - 70, y: sy - 45, width: 140, height: 130 } }), caption });
    expect(errors).toEqual([]);
    await close();
  }
  await strip(browser, cells, out('flash-relic-vs-hurt'), 420);
});

// the debug panel's clip picker, at the smallest window we support and at 1280
for (const size of [
  { width: 1024, height: 600 },
  { width: 1280, height: 720 },
]) {
  test(`polish ${TAG}: debug clip picker at ${size.width}x${size.height}`, async ({ browser }) => {
    const { page, errors, close } = await open(browser, '/?showcase&empty&hp=100', 1, size);
    await page.waitForTimeout(1500);
    await page.keyboard.press('Control+Shift+KeyD');
    const panel = page.getByRole('complementary', { name: 'Debug panel' });
    await expect(panel).toBeVisible();
    const sel = panel.getByRole('combobox', { name: 'Replica clip' });
    await sel.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    // nothing in the panel is wider than the panel
    const over = await panel.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
    const row = await sel.evaluate((el) => {
      const r = el.parentElement!.getBoundingClientRect();
      const p = el.closest('.debug')!.getBoundingClientRect();
      return { left: r.left - p.left, right: p.right - r.right, height: r.height };
    });
    expect(row.left).toBeGreaterThanOrEqual(0);
    expect(row.right).toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: out(`debug-clip-picker-${size.width}x${size.height}`) });
    expect(errors).toEqual([]);
    await close();
  });
}

// A hit, frame by frame: the blade against the flash and the slash arc. The sim freezes on
// the hit; `fxHold` lets the visual clock run on that long (it stands still for the hit-stop first).
test(`polish ${TAG}: a hit, the blade against the flash`, async ({ browser }) => {
  test.setTimeout(300_000);
  const cells: { png: Buffer; caption: string }[] = [];
  for (const hold of [0, 0.02, 0.04, 0.08, 0.14]) {
    const { page, errors, close } = await open(browser, `/?showcase&closer&hp=100&freezeOn=hit&fxHold=${hold}`, 2);
    await page.waitForTimeout(1200);
    const c = await centre(page);
    // the rusher comes in from the player's screen-left
    await page.mouse.move(c.x - 190, c.y + 35);
    await page.mouse.down();
    await logged(page, 'hit');
    await page.mouse.up();
    await page.waitForTimeout(hold * 1000 + 700);
    cells.push({ png: await page.screenshot({ clip: { x: c.x - 200, y: c.y - 60, width: 300, height: 200 } }), caption: `hit +${hold.toFixed(2)} s` });
    expect(errors).toEqual([]);
    await close();
  }
  await strip(browser, cells, out('hit-frames'), 450);
});

// the dash, start to end, with the feet in the crop (it travels toward the screen's right)
test(`polish ${TAG}: dash strip`, async ({ browser }) => {
  test.setTimeout(300_000);
  const cells: { png: Buffer; caption: string }[] = [];
  for (const hold of [0, 0.03, 0.06, 0.1, 0.14, 0.3]) {
    const { page, errors, close } = await open(browser, `/?showcase&empty&closer&hp=100&freezeOn=dash&fxHold=${hold}`, 2);
    await page.waitForTimeout(1500);
    const c = await centre(page);
    await page.mouse.move(c.x + 300, c.y);
    await page.waitForTimeout(100);
    await page.keyboard.press('Space');
    await logged(page, 'dash');
    await page.waitForTimeout(hold * 1000 + 600);
    cells.push({ png: await page.screenshot({ clip: { x: c.x - 80, y: c.y - 70, width: 380, height: 230 } }), caption: `+${hold.toFixed(2)} s` });
    expect(errors).toEqual([]);
    await close();
  }
  await strip(browser, cells, out('dash'), 380);
});
