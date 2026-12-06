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
    // a representative mid-fight frame: encounter 4 on, HP and link partly used
    // (god mode keeps HP there; an idle real run would just die by 0:07)
    await page.goto('/?showcase=encounter4&hp=62&link=58');
    await page.waitForTimeout(3500);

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
    await page.screenshot({ path: `screenshots/ui-after-${size.width}x${size.height}.png` });
    // every UI panel is fully inside the window
    for (const sel of ['.hud__meters', '.hud__wave', '.hud__phase', '.comms', '.side-panel', '.side__inner--info']) {
      for (const el of await page.locator(sel).all()) {
        const b = await el.boundingBox();
        if (!b || b.width === 0) continue; // hidden (e.g. panels with no room)
        expect(b.x, sel).toBeGreaterThanOrEqual(-0.5);
        expect(b.y, sel).toBeGreaterThanOrEqual(-0.5);
        expect(b.x + b.width, sel).toBeLessThanOrEqual(size.width + 0.5);
        expect(b.y + b.height, sel).toBeLessThanOrEqual(size.height + 0.5);
      }
    }
    // wide windows: comms in the left panel, controls and stats in the right; narrow: comms overlay
    const wide = size.width > size.height * (16 / 9) + 460;
    await expect(page.locator('#side-left .comms')).toHaveCount(wide ? 1 : 0);
    await expect(page.locator('.comms-overlay .comms')).toHaveCount(wide ? 0 : 1);
    expect(errors).toEqual([]);
  });
}

// ---- UI (Task 9): title, pause, victory, defeat, comms overlay ----
test('title screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'screenshots/ui-title-1280x720.png' });
});

test('pause menu (stats inside it on a window with no side room)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.getByText('Click to start').click();
  await page.waitForTimeout(3500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'screenshots/ui-pause-1280x720.png' });
  await page.screenshot({ path: 'screenshots/ui-pause-after-1280x720.png' });
});

test('pause menu on an ultrawide keeps the side panels lit', async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1080 });
  await page.goto('/?showcase=encounter4&hp=62&link=58');
  await page.waitForTimeout(2500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const view = (await page.locator('canvas.game-view').boundingBox())!;
  const scrim = (await page.locator('.menu--pause').boundingBox())!;
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(scrim[k], k).toBeCloseTo(view[k], 0);
  expect(scrim.width).toBeLessThan(2560 - 400);
  await page.screenshot({ path: 'screenshots/ui-pause-2560x1080.png' });
});

for (const kind of ['victory', 'defeat'] as const) {
  test(`${kind} screen with time, kills and Restart`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?showcase');
    await page.waitForTimeout(1200);
    await page.evaluate((k) => {
      const st = (window as unknown as { __tether: { state: any } }).__tether.state;
      if (k === 'victory') {
        st.encounter.index = 4;
        // every group of the last encounter counts as sent, so the room is really clear
        st.encounter.reinforced = 99;
        for (const e of st.enemies) e.state = 'dead';
      } else {
        st.settings.godMode = false;
        st.player.hp = 0;
      }
    }, kind);
    await page.getByRole('button', { name: 'Restart', exact: true }).waitFor({ timeout: 5000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `screenshots/ui-${kind}-1280x720.png` });
    // Restart goes back to a fresh fight
    await page.getByRole('button', { name: 'Restart', exact: true }).click();
    await expect(page.locator('.menu')).toBeHidden();
    await expect(page.locator('.hud__wave-n')).toHaveText('1 / 5');
  });
}

test('comms overlay in a corner of the game view at 1024x600', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto('/');
  await page.getByText('Click to start').click();
  await page.waitForTimeout(1500);
  await expect(page.locator('.comms-overlay .comms__line--live')).toBeVisible();
  const { v, o } = await page.evaluate(() => {
    const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
    return { v: r('canvas.game-view'), o: r('.comms-overlay .comms__line--live') };
  });
  expect(o.left).toBeGreaterThanOrEqual(v.left);
  expect(o.bottom).toBeLessThanOrEqual(v.bottom);
  await page.screenshot({ path: 'screenshots/ui-comms-overlay-1024x600.png' });
});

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

test('resizing while paused rebuilds the pause content and keeps the scrim on the view', async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1080 });
  await page.goto('/?showcase=encounter4&hp=62&link=58');
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await expect(page.locator('.menu--pause .menu__info')).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(500);
  await expect(page.locator('.menu--pause .menu__info')).toHaveCount(1);
  const view = (await page.locator('canvas.game-view').boundingBox())!;
  const scrim = (await page.locator('.menu--pause').boundingBox())!;
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(scrim[k], k).toBeCloseTo(view[k], 0);
  await page.setViewportSize({ width: 2560, height: 1080 });
  await page.waitForTimeout(500);
  await expect(page.locator('.menu--pause .menu__info')).toHaveCount(0);
});

test('resizing mid-fight keeps the view at most 16:9 and on screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.getByText('Click to start').click();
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

// ---- input (Task 7): drive the game with real key presses and clicks ----------
// Uses the `?showcase` hooks (src/debug/showcase.ts): god mode, one enemy of each
// kind, `window.__tether` for the live state and an event log, and `freezeOn`
// to stop the sim on the step an event happened so the shot catches it.
type Tether = { state: { player: { pos: { x: number; z: number } }; link: { depth: number; tier: number } }; log: { type: string }[] };
const tether = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __tether: Tether }).__tether);

async function viewCentre(page: import('@playwright/test').Page): Promise<{ x: number; y: number }> {
  const v = (await page.locator('canvas.game-view').boundingBox())!;
  return { x: v.x + v.width / 2, y: v.y + v.height / 2 };
}

test('W moves the player up the screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?showcase');
  await page.waitForTimeout(500);
  const before = (await tether(page)).state.player.pos;
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(500);
  await page.keyboard.up('KeyW');
  // the player should now stand straight above the arena centre on screen
  await page.screenshot({ path: 'screenshots/input-move-w-1280x720.png' });
  const after = (await tether(page)).state.player.pos;
  const dx = after.x - before.x;
  const dz = after.z - before.z;
  // up the screen is world (-1, -1)/√2 for the isometric camera
  expect(Math.hypot(dx, dz)).toBeGreaterThan(0.5);
  expect(dx).toBeLessThan(0);
  expect(dz).toBeLessThan(0);
  expect(Math.abs(dx - dz)).toBeLessThan(0.2 * Math.hypot(dx, dz));
});

test('a swing (left click toward the rusher)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?showcase&freezeOn=swing');
  await page.waitForTimeout(1200);
  const c = await viewCentre(page);
  // the rusher comes in from the player's screen-left
  await page.mouse.move(c.x - 160, c.y + 30);
  await page.mouse.down();
  await page.waitForFunction(() => (window as unknown as { __tether: Tether }).__tether.log.some((e) => e.type === 'swing'));
  await page.mouse.up();
  await page.waitForTimeout(150);
  await page.screenshot({ path: 'screenshots/input-swing-1280x720.png' });
  expect(errors).toEqual([]);
});

test('a phase step (E toward the mouse)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  // phase step needs a Deep link (tier 2); held there, or the showcase jammer would pull it down
  await page.goto('/?showcase&freezeOn=phase&link=80&holdLink');
  await page.waitForTimeout(1200);
  const c = await viewCentre(page);
  await page.mouse.move(c.x + 260, c.y - 60);
  const before = (await tether(page)).state;
  expect(before.link.tier).toBeGreaterThanOrEqual(2);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => (window as unknown as { __tether: Tether }).__tether.log.some((e) => e.type === 'phase'));
  await page.waitForTimeout(150);
  const t = await tether(page);
  expect(t.log.filter((e) => e.type === 'phase')).toHaveLength(1);
  await page.screenshot({ path: 'screenshots/input-phase-1280x720.png' });
});

test('shallow link: input is never nudged, phase step is refused once per press', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?showcase&link=20');
  await page.waitForTimeout(300);
  const start = (await tether(page)).state.player.pos;
  await page.waitForTimeout(1500);
  const after = (await tether(page)).state.player.pos;
  // no key held: no drift (enemies may jostle the replica a little, never steer it)
  expect(Math.hypot(after.x - start.x, after.z - start.z)).toBeLessThan(0.2);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(400);
  const t = await tether(page);
  expect(t.log.filter((e) => e.type === 'phaseDenied')).toHaveLength(1);
  expect(t.log.filter((e) => e.type === 'phase')).toHaveLength(0);
  await page.screenshot({ path: 'screenshots/input-shallow-1280x720.png' });
});

// ---- feel and readability (Task 8) ---------------------------------------------
// The real encounter 4 (2 jammers, 2 rushers, 3 shooters), frozen at a moment
// when both rushers and all three shooters are winding up. The check: can every
// enemy kind and every incoming attack be told apart, without colour too?
test('encounter 4 fight, every attack telegraphed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?showcase=encounter4&freezeAt=3.45');
  await page.waitForFunction(() => (window as unknown as { __tether: Tether & { state: { time: number } } }).__tether.state.time >= 3.44);
  await page.waitForTimeout(300);
  // "before" (same moment, before Task 8) is kept as fx-encounter4-before-1280x720.png
  await page.screenshot({ path: 'screenshots/fx-encounter4-after-1280x720.png' });
  // the readability check: the same frame with all colour removed
  await page.evaluate(() => (document.documentElement.style.filter = 'grayscale(1)'));
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'screenshots/fx-encounter4-after-gray-1280x720.png' });
  expect(errors).toEqual([]);
});

test('a hit: white flash, spark and hit-stop (visual only)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?showcase&freezeOn=hit&fxHold=0.03');
  await page.waitForTimeout(1200);
  const c = await viewCentre(page);
  // keep swinging until a hit lands. The aim sweeps round the replica (the rusher
  // starts screen-left but ends up wherever its charge leaves it), so a swing is
  // sure to face an enemy within a turn or two.
  for (let i = 0; i < 40; i++) {
    if ((await tether(page)).log.some((e) => e.type === 'hit')) break;
    const a = Math.PI + (i * Math.PI) / 4;
    await page.mouse.move(c.x + Math.cos(a) * 160, c.y + Math.sin(a) * 100);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(140);
  }
  expect((await tether(page)).log.some((e) => e.type === 'hit')).toBe(true);
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'screenshots/fx-hit-1280x720.png' });
  expect(errors).toEqual([]);
});

test('ship pulling away: edge pulse and flickering cabin lights', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?showcase=pullaway');
  await page.waitForTimeout(2500);
  expect((await tether(page)).log.some((e) => e.type === 'pullAwayEnd')).toBe(false);
  await page.screenshot({ path: 'screenshots/fx-pullaway-1280x720.png' });
});

test('screen shake can be turned off and the choice is remembered', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.addInitScript(() => localStorage.setItem('tether.settings', JSON.stringify({ shake: false })));
  await page.goto('/?showcase');
  await page.waitForTimeout(500);
  const stored = await page.evaluate(() => (window as unknown as { __tether: { settings: { shake: boolean } } }).__tether.settings.shake);
  expect(stored).toBe(false);
});

test('combo hit 3 leaves a bigger slash arc', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?showcase&freezeOn=swing&freezeSkip=2');
  await page.waitForTimeout(300);
  const c = await viewCentre(page);
  // swing into open floor, away from the enemies
  await page.mouse.move(c.x + 200, c.y + 60);
  for (let i = 0; i < 3; i++) {
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(170);
  }
  await page.waitForFunction(() => (window as unknown as { __tether: Tether }).__tether.log.filter((e) => e.type === 'swing').length === 3);
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'screenshots/fx-slash-finisher-1280x720.png' });
});

// ---- Task 11: debug panel and save codes ----
for (const size of [
  { width: 1280, height: 720 },
  { width: 1024, height: 600 },
  { width: 3440, height: 1440 },
]) {
  test(`debug panel open at ${size.width}x${size.height} stays inside the window`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize(size);
    await page.goto('/?showcase=encounter4&hp=62&link=58');
    await page.waitForTimeout(1500);
    await page.keyboard.press('Control+Shift+KeyD');
    const panel = page.locator('.debug');
    await expect(panel).toBeVisible();
    await panel.getByText('Live tuning').click();
    await panel.getByText('link.json').click();
    await page.waitForTimeout(500);
    const b = (await panel.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(size.width);
    expect(b.y + b.height).toBeLessThanOrEqual(size.height);
    await page.screenshot({ path: `screenshots/debug-panel-${size.width}x${size.height}.png` });
    expect(errors).toEqual([]);
  });
}

test('pause menu save code page, with a bad code rejected', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.getByText('Click to start').click();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Export / import save' }).click();
  await page.getByRole('textbox', { name: 'Save code to load' }).fill('abc123');
  await page.getByRole('button', { name: 'Load code' }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'screenshots/ui-savecode-1280x720.png' });
});

test('pause menu at 1024x600 fits', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto('/');
  await page.getByText('Click to start').click();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const card = (await page.locator('.menu__card').boundingBox())!;
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.y + card.height).toBeLessThanOrEqual(600);
  // everything shows without scrolling, Restart included
  const fits = await page.locator('.menu__card').evaluate((c) => c.scrollHeight <= c.clientHeight + 1 && c.scrollWidth <= c.clientWidth + 1);
  expect(fits).toBe(true);
  await expect(page.getByRole('button', { name: 'Restart run' })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'screenshots/ui-pause-1024x600.png' });
});

// Replica look review (Task 3): the replica at the normal fight camera and at
// `closer` (15% closer), for Eric to judge. Pairs: <name>-normal.png / -closer.png.
{
  type Tether = { log: { time: number; type: string }[] };
  const SETUPS = [
    { name: 'replica-alone', url: '/?showcase&alone&hp=100', wait: 'time' as const },
    { name: 'fight-tier0', url: '/?showcase=encounter4&hp=70&link=10&holdLink', wait: 'time' as const },
    { name: 'fight-tier3', url: '/?showcase=encounter4&hp=70&link=95&holdLink', wait: 'time' as const },
    { name: 'relic-counter', url: '/?showcase&link=95&holdLink&freezeOn=relicCounter&fxHold=0.16', wait: 'counter' as const },
  ];
  for (const setup of SETUPS)
    for (const cam of ['normal', 'closer'] as const) {
      test(`replica review: ${setup.name}, ${cam} camera`, async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
        const page = await ctx.newPage();
        const errors: string[] = [];
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text());
        });
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(setup.url + (cam === 'closer' ? '&closer' : ''));
        await page.waitForFunction(() => document.body.dataset.replica === 'ready', undefined, { timeout: 30_000 });
        if (setup.wait === 'counter') {
          await page.waitForFunction(() => (window as unknown as { __tether: Tether }).__tether.log.some((e) => e.type === 'relicCounter'), undefined, {
            timeout: 60_000,
          });
          await page.waitForTimeout(500);
        } else await page.waitForTimeout(2500);
        await page.screenshot({ path: `screenshots/replica-review/${setup.name}-${cam}.png` });
        expect(errors).toEqual([]);
        await ctx.close();
      });
    }
}

// Replica animation (replica look, Task 6): six-frame strips of a full combo, a dash
// and a phase step, the replica alone in the arena at the closer camera. Each frame is
// its own page load: the sim freezes on the move's event (`freezeOn`, `freezeSkip`)
// and the visual clock runs on `fxHold` seconds before it holds too, so frame k shows
// the pose `fxHold` seconds after the move started. Saved as
// screenshots/replica-anim/<tag>-<move>.png, tag from STRIP_TAG (default `after`).
{
  type Tether = { log: { type: string }[] };
  const TAG = process.env.STRIP_TAG ?? 'after';
  type Frame = { skip: number; hold: number };
  const STRIPS: { move: string; event: string; url: string; frames: Frame[]; act: 'hold-attack' | 'dash' | 'phase' }[] = [
    {
      move: 'combo',
      event: 'swing',
      url: '/?showcase&empty&closer&hp=100',
      act: 'hold-attack',
      frames: [
        { skip: 0, hold: 0.03 },
        { skip: 0, hold: 0.1 },
        { skip: 1, hold: 0.03 },
        { skip: 1, hold: 0.1 },
        { skip: 2, hold: 0.1 },
        { skip: 2, hold: 0.3 },
      ],
    },
    {
      move: 'dash',
      event: 'dash',
      url: '/?showcase&empty&closer&hp=100',
      act: 'dash',
      frames: [0, 0.03, 0.06, 0.1, 0.14, 0.3].map((hold) => ({ skip: 0, hold })),
    },
    {
      move: 'phase',
      event: 'phase',
      url: '/?showcase&empty&closer&hp=100&link=80&holdLink',
      act: 'phase',
      frames: [0.02, 0.07, 0.13, 0.2, 0.3, 0.5].map((hold) => ({ skip: 0, hold })),
    },
  ];
  for (const strip of STRIPS) {
    test(`replica animation strip: ${strip.move}`, async ({ browser }) => {
      test.setTimeout(240_000);
      const shots: string[] = [];
      for (const f of strip.frames) {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
        const page = await ctx.newPage();
        const errors: string[] = [];
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text());
        });
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(`${strip.url}&freezeOn=${strip.event}&freezeSkip=${f.skip}&fxHold=${f.hold}`);
        await page.waitForFunction(() => document.body.dataset.replica === 'ready', undefined, { timeout: 30_000 });
        // past the spawn clip, standing ready
        await page.waitForTimeout(1500);
        const c = await viewCentre(page);
        // everything goes toward the screen's right, into open floor
        await page.mouse.move(c.x + 300, c.y);
        await page.waitForTimeout(100);
        if (strip.act === 'hold-attack') await page.mouse.down();
        else await page.keyboard.press(strip.act === 'dash' ? 'Space' : 'KeyE');
        const want = f.skip + 1;
        const ev = strip.event;
        await page.waitForFunction(
          ([e, n]) => (window as unknown as { __tether: Tether }).__tether.log.filter((x) => x.type === e).length >= (n as number),
          [ev, want] as const,
          { timeout: 20_000 },
        );
        if (strip.act === 'hold-attack') await page.mouse.up();
        await page.waitForTimeout(f.hold * 1000 + 600);
        // tight round the replica (it stands just below the view centre; dash and phase travel up-right)
        const clip = strip.move === 'combo' ? { x: c.x - 110, y: c.y - 15, width: 220, height: 150 } : { x: c.x - 80, y: c.y - 110, width: 380, height: 200 };
        const png = await page.screenshot({ clip });
        shots.push(png.toString('base64'));
        expect(errors).toEqual([]);
        await ctx.close();
      }
      // the six frames side by side, each labelled with its time after the move
      const ctx = await browser.newContext({ viewport: { width: 2400, height: 600 } });
      const page = await ctx.newPage();
      const cells = shots
        .map(
          (b, i) =>
            `<figure><img src="data:image/png;base64,${b}"><figcaption>${strip.event === 'swing' ? `hit ${strip.frames[i].skip + 1} ` : ''}+${strip.frames[i].hold.toFixed(2)} s</figcaption></figure>`,
        )
        .join('');
      await page.setContent(
        `<style>body{margin:0;background:#0b0e14;color:#c8d2e1;font:16px system-ui}#s{display:flex;gap:4px;padding:4px;width:max-content}figure{margin:0;position:relative}img{display:block;width:380px}figcaption{position:absolute;left:8px;top:6px}</style><div id="s">${cells}</div>`,
      );
      await page.locator('#s').screenshot({ path: `screenshots/replica-anim/${TAG}-${strip.move}.png` });
      await ctx.close();
    });
  }
}
