import { readFileSync } from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';

// the version badge shows package.json's version (playwright runs from the repo root)
const VERSION = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;

// Loads the built game in a headless browser and fails on any console error
// or uncaught page error. Also checks that the version badge is on screen and
// that the game view is a live WebGL canvas (not the "needs WebGL" note).
test('game loads with no console errors and shows the version', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  await page.goto('/');
  // the title screen blocks the game until the first click
  await expect(page.getByText('Click to start')).toBeVisible();
  await page.getByText('Click to start').click();
  // the replica model (public/models/replica.glb) loaded and replaced the capsule
  await page.waitForFunction(() => document.body.dataset.replica === 'ready', undefined, { timeout: 15_000 });

  expect(errors).toEqual([]);
  await expect(page.getByText(`v${VERSION}`)).toBeVisible();

  // WebGL really works: the fallback note is absent and the game canvas holds
  // a live WebGL context with a non-zero drawing buffer.
  await expect(page.getByText('needs WebGL')).toHaveCount(0);
  const canvas = page.locator('canvas.game-view');
  await expect(canvas).toHaveCount(1);
  const gl = await canvas.evaluate((c: HTMLCanvasElement) => {
    // getContext returns the context three.js already made (or null if it is another kind).
    const ctx = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    return ctx ? { lost: ctx.isContextLost(), w: ctx.drawingBufferWidth, h: ctx.drawingBufferHeight } : null;
  });
  expect(gl).not.toBeNull();
  expect(gl!.lost).toBe(false);
  expect(gl!.w).toBeGreaterThan(0);
  expect(gl!.h).toBeGreaterThan(0);
});

// Plays for a moment with real keys and clicks (move, aim, attack, dash, phase,
// right click) and fails on any console error.
test('keyboard and mouse controls run with no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await page.goto('/');
  await page.getByText('Click to start').click();
  await page.waitForTimeout(500);
  const v = (await page.locator('canvas.game-view').boundingBox())!;
  await page.mouse.move(v.x + v.width * 0.7, v.y + v.height * 0.4);
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await page.mouse.down();
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.keyboard.press('Space');
  await page.keyboard.press('KeyE');
  await page.mouse.click(v.x + v.width * 0.3, v.y + v.height * 0.6, { button: 'right' });
  await page.keyboard.up('KeyW');
  await page.keyboard.up('KeyD');
  await page.waitForTimeout(300);
  expect(errors).toEqual([]);
});

// The title screen blocks the sim; after the click the HUD and a comms line show,
// Esc pauses (and the clock stops), and clicking a comms line never attacks.
test('title, HUD, comms line and pause menu work with no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(page.locator('.hud__wave-n')).toHaveText('1 / 5');
  await page.waitForTimeout(800);
  // nothing has run behind the title: no comms line yet, still on the title
  await expect(page.locator('.comms__line')).toHaveCount(0);
  await page.getByText('Click to start').click();
  await expect(page.locator('.comms__line--live')).toHaveCount(1);
  await expect(page.locator('.comms__line--live')).toContainText('Morning, Captain');
  // a fresh run starts shallow (depth 20): phase step waits for a Deep link
  await expect(page.locator('.hud__phase')).toHaveAttribute('data-ready', 'false');
  await expect(page.locator('.hud__phase-state')).toHaveText('needs Deep');
  await expect(page.locator('.meter--link .meter__num')).toHaveText('20');
  // click the line away: it must not count as an attack and the line goes
  await page.locator('.comms__line--live').click();
  await expect(page.locator('.comms__line--live')).not.toContainText('Morning, Captain');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Paused')).toBeVisible();
  await expect(page.getByText('Screen shake')).toBeVisible();
  // 1280x720 has no side room, so the stats live in the pause menu
  await expect(page.locator('.menu .stats')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Paused')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// Switching window or hiding the tab pauses a running fight (and its sound), but
// never the title screen.
test('losing focus or hiding the tab pauses the fight, with no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await page.addInitScript(() => {
    const w = window as unknown as { AudioContext: typeof AudioContext; __ctx?: AudioContext };
    const Real = w.AudioContext;
    w.AudioContext = class extends Real {
      constructor(...a: ConstructorParameters<typeof AudioContext>) {
        super(...a);
        w.__ctx = this;
      }
    };
  });
  await page.goto('/');
  await expect(page.getByText('Click to start')).toBeVisible();
  // the title screen has nothing to pause
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.getByText('Paused')).toHaveCount(0);
  await expect(page.getByText('Click to start')).toBeVisible();

  await page.getByText('Click to start').click();
  await page.waitForTimeout(500);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.getByText('Paused')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Paused')).toHaveCount(0);

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByText('Paused')).toBeVisible();
  // the sound is held at once, without waiting for a frame
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __ctx?: AudioContext }).__ctx?.state))
    .toBe('suspended');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  // coming back leaves the pause menu up until the player resumes
  await page.waitForTimeout(300);
  await expect(page.getByText('Paused')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Paused')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// Audio starts on the first click or key press only: no AudioContext may exist
// before the title click, and one must exist (and be wired up) after it.
test('no AudioContext before the first gesture; one after, with no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.text().includes('AudioContext')) errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await page.addInitScript(() => {
    const w = window as unknown as { AudioContext: typeof AudioContext; __audioMade: number };
    w.__audioMade = 0;
    const Real = w.AudioContext;
    w.AudioContext = class extends Real {
      constructor(...a: ConstructorParameters<typeof AudioContext>) {
        super(...a);
        w.__audioMade++;
      }
    };
  });
  await page.goto('/');
  await expect(page.getByText('Click to start')).toBeVisible();
  await page.waitForTimeout(1500);
  const made = () => page.evaluate(() => (window as unknown as { __audioMade: number }).__audioMade);
  expect(await made()).toBe(0);
  await page.getByText('Click to start').click();
  await page.waitForTimeout(800);
  expect(await made()).toBe(1);
  // the volume slider lives in the pause menu and is saved
  await page.keyboard.press('Escape');
  const slider = page.getByRole('slider', { name: 'Master volume' });
  await expect(slider).toBeVisible();
  await slider.fill('30');
  await expect(page.getByText('Volume: 30%')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tether.save') ?? '{}').settings?.volume)).toBeCloseTo(0.3);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

// Debug panel: hidden until Ctrl+Shift+D; spawning at the cursor works; typing
// in a tuning field never moves the replica; it stays inside a small window.
test('Ctrl+Shift+D opens the debug panel and a debug spawn works, with no console errors', async ({ page }) => {
  test.setTimeout(60_000); // the longest smoke test: it waits for two waves to start
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto('/');
  await page.getByText('Click to start').click();
  const panel = page.getByRole('complementary', { name: 'Debug panel' });
  await expect(panel).toBeHidden();
  await page.keyboard.press('Control+Shift+KeyD');
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(1024);
  expect(box.y + box.height).toBeLessThanOrEqual(600);

  // once wave 1 is on the floor, only our spawns change the count (the replica isn't attacking)
  await panel.getByRole('checkbox', { name: /God mode/ }).check();
  // a mouse change hands the keyboard straight back to the game: no control in
  // the panel keeps focus, so WASD moves the replica without an extra click
  const focusInPanel = () => page.evaluate(() => !!document.activeElement?.closest('.debug'));
  expect(await focusInPanel()).toBe(false);
  const hpSlider = (await panel.getByRole('slider', { name: 'HP' }).boundingBox())!;
  await page.mouse.click(hpSlider.x + hpSlider.width * 0.8, hpSlider.y + hpSlider.height / 2);
  expect(await focusInPanel()).toBe(false);
  await panel.getByText('Player and link').click();
  await panel.getByText('Player and link').click();
  expect(await focusInPanel()).toBe(false);
  const status = panel.locator('.debug__status');
  await expect(status).toContainText('fighting', { timeout: 10_000 });
  const count = async () => Number(/Enemies: (\d+)/.exec((await status.textContent()) ?? '')?.[1]);
  const n0 = await count();
  expect(n0).toBeGreaterThan(0);
  await panel.getByRole('button', { name: 'rusher' }).click();
  const v = (await page.locator('canvas.game-view').boundingBox())!;
  await page.mouse.click(v.x + v.width * 0.35, v.y + v.height * 0.5);
  await page.mouse.click(v.x + v.width * 0.3, v.y + v.height * 0.6);
  await expect(status).toContainText(`Enemies: ${n0 + 2}`);
  await page.keyboard.press('Escape'); // stops spawning, does not pause
  await expect(page.getByText('Paused')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Kill all' }).click();
  // between waves the link settles toward its baseline within a second or two, so
  // wait for the next wave: in a fight the depth stays where the button puts it
  await expect(status).toContainText('Wave 2', { timeout: 10_000 });
  await expect(status).toContainText('fighting', { timeout: 10_000 });
  // a tier button shows that tier's name on the link meter
  await panel.getByRole('button', { name: 'Tier 2', exact: true }).click();
  await expect(page.locator('.meter__tier')).toHaveText('Deep');
  await panel.getByRole('button', { name: 'Tier 3', exact: true }).click();
  await expect(page.locator('.meter__tier')).toHaveText('Resonant');
  await panel.getByRole('button', { name: 'Trigger ship pull-away (10 s)' }).click();
  await page.waitForTimeout(300);

  // tuning: typing into a field edits the value and never reaches the game
  await panel.getByText('Live tuning').click();
  await panel.getByText('weapons.json').click();
  const field = panel.getByRole('spinbutton', { name: 'weapons.json phaseStep.distance' });
  await field.fill('');
  await field.pressSequentially('7');
  await expect(field).toHaveValue('7');
  // a number field keeps the keyboard while typing
  expect(await focusInPanel()).toBe(true);
  await page.keyboard.press('Control+Shift+KeyD');
  await expect(panel).toBeHidden();
  expect(errors).toEqual([]);
});

// A corrupt save code shows a friendly error and leaves the save as it was.
test('importing a bad save code shows an error and keeps the save', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await page.goto('/');
  await page.getByText('Click to start').click();
  await page.keyboard.press('Escape');
  // no low-link penalty setting any more (link rework): change screen shake to have a save to keep
  await expect(page.getByRole('button', { name: /penalty/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Screen shake: On' }).click();
  await expect(page.getByRole('button', { name: 'Screen shake: Off' })).toBeVisible();
  const before = await page.evaluate(() => localStorage.getItem('tether.save'));
  expect(JSON.parse(before!).settings.shake).toBe(false);
  expect(JSON.parse(before!).saveVersion).toBe(3);
  expect(JSON.parse(before!).settings).not.toHaveProperty('penalty');
  await page.getByRole('button', { name: 'Export / import save' }).click();
  const code = await page.getByRole('textbox', { name: 'Your save code' }).inputValue();
  expect(code.length).toBeGreaterThan(20);
  await page.getByRole('textbox', { name: 'Save code to load' }).fill('this is not a save code');
  await page.getByRole('button', { name: 'Load code' }).click();
  await expect(page.getByRole('alert')).toContainText('not changed');
  expect(await page.evaluate(() => localStorage.getItem('tether.save'))).toBe(before);
  // a good code loads
  await page.getByRole('textbox', { name: 'Save code to load' }).fill(code);
  await page.getByRole('button', { name: 'Load code' }).click();
  await expect(page.getByRole('alert')).toContainText('Save loaded');
  expect(errors).toEqual([]);
});

// Frame time with the replica model in a full fight: encounter 4's opening group topped
// up with debug-spawned rushers to twelve enemies, at 1280x720.
//
// The aim is 50 fps: a mean frame of 20 ms or less. Headless Chromium on a CI runner has
// no GPU (SwiftShader draws on the CPU), and there the old capsule build alone takes
// about 200 ms a frame. So the test also measures the capsule (the fallback the game
// shows when replica.glb fails to load). If the capsule is over 20 ms, the replica must
// stay within 1.3 times the capsule; otherwise the replica itself must be 20 ms or less.
//
// To keep a shared runner's noise out of the comparison, both builds are set up side
// by side and measured in alternating rounds: while one is measured, the other page's
// frames are held (its requestAnimationFrame callbacks wait in a queue, so it draws
// nothing and its game loop stands still), so the two never compete for the CPU and a
// slow stretch on the runner hits both. Each build gets 48 frames in all, and the comparison uses the trimmed mean
// of the frame gaps (the slowest and fastest tenth dropped), not a median, which snaps
// to display-refresh steps.
test('the replica model costs at most 1.3x the capsule fallback in a twelve-enemy fight', async ({ browser }) => {
  test.setTimeout(300_000);
  const TARGET_MS = 20;
  const RATIO = 1.3;
  const ENEMIES = 12;
  const ROUNDS = 4;
  const FRAMES_PER_ROUND = 12;

  const contexts: BrowserContext[] = [];
  const hold = (page: Page, h: boolean): Promise<void> =>
    page.evaluate((x) => (window as unknown as { holdFrames: (h: boolean) => void }).holdFrames(x), h);
  try {
    /** Opens the game, replica or capsule, in the twelve-enemy fight with the debug panel closed. */
    async function setUp(withReplica: boolean): Promise<{ page: Page; errors: string[] }> {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      contexts.push(ctx);
      // test-only switch: while held, frame callbacks queue up instead of running
      await ctx.addInitScript(() => {
        const raf = window.requestAnimationFrame.bind(window);
        let held = false;
        const queued: FrameRequestCallback[] = [];
        (window as unknown as { holdFrames: (h: boolean) => void }).holdFrames = (h) => {
          held = h;
          if (!h) for (const cb of queued.splice(0)) raf(cb);
        };
        window.requestAnimationFrame = (cb) => {
          if (!held) return raf(cb);
          queued.push(cb);
          return 0;
        };
      });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
      });
      page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
      // the capsule: the model never arrives, so the game falls back to it
      if (!withReplica) await page.route('**/models/replica.glb', (r) => r.abort());
      await page.goto('/');
      await page.getByText('Click to start').click();
      if (withReplica) await page.waitForFunction(() => document.body.dataset.replica === 'ready', undefined, { timeout: 30_000 });
      await page.keyboard.press('Control+Shift+KeyD');
      const panel = page.getByRole('complementary', { name: 'Debug panel' });
      await expect(panel).toBeVisible({ timeout: 30_000 });
      await panel.getByRole('checkbox', { name: /God mode/ }).check();
      await panel.getByRole('combobox', { name: 'Encounter to jump to' }).selectOption('3');
      await panel.getByRole('button', { name: 'Jump' }).click();
      const status = panel.locator('.debug__status');
      await expect(status).toContainText('Wave 4', { timeout: 30_000 });
      await expect(status).toContainText('fighting', { timeout: 30_000 });
      const count = async (): Promise<number> => Number(/Enemies: (\d+)/.exec((await status.textContent()) ?? '')?.[1] ?? 0);
      await panel.getByRole('button', { name: 'rusher' }).click();
      const v = (await page.locator('canvas.game-view').boundingBox())!;
      // top up to twelve; a click that misses or an enemy that falls meanwhile just takes another click
      for (let i = 0; i < 20 && (await count()) < ENEMIES; i++) {
        await page.mouse.click(v.x + v.width * (0.35 + 0.05 * (i % 7)), v.y + v.height * (0.38 + 0.04 * Math.floor(i / 7)));
        await page.waitForTimeout(250);
      }
      await expect.poll(count, { timeout: 15_000 }).toBeGreaterThanOrEqual(ENEMIES);
      await page.keyboard.press('Escape'); // stops spawning
      await page.keyboard.press('Control+Shift+KeyD'); // the panel's own readout is not part of the game
      await expect(panel).toBeHidden();
      await hold(page, true);
      return { page, errors };
    }

    /** Lets the page's frames run, lets it settle for a second, records `frames` rAF gaps (ms), holds it again. */
    async function measure(p: { page: Page }, frames: number): Promise<number[]> {
      await hold(p.page, false);
      const gaps = await p.page.evaluate(
        (n) =>
          new Promise<number[]>((resolve) => {
            const out: number[] = [];
            let start = 0;
            let settled = 0;
            let last = 0;
            const frame = (now: number): void => {
              if (!start) start = now;
              settled++;
              // settle: at least a second and three frames after the hold ends
              if (now - start > 1000 && settled > 3 && last) out.push(now - last);
              last = now;
              if (out.length < n) requestAnimationFrame(frame);
              else resolve(out);
            };
            requestAnimationFrame(frame);
          }),
        frames,
      );
      await hold(p.page, true);
      return gaps;
    }

    const began = Date.now();
    const replica = await setUp(true);
    const capsule = await setUp(false);
    const gaps = { replica: [] as number[], capsule: [] as number[] };
    for (let round = 0; round < ROUNDS; round++) {
      // alternate which goes first, so neither always follows the other's wake-up
      const order = round % 2 === 0 ? (['replica', 'capsule'] as const) : (['capsule', 'replica'] as const);
      for (const which of order) gaps[which].push(...(await measure(which === 'replica' ? replica : capsule, FRAMES_PER_ROUND)));
    }
    const trimmedMean = (xs: number[]): number => {
      const s = [...xs].sort((a, b) => a - b);
      const cut = Math.floor(s.length / 10);
      const kept = s.slice(cut, s.length - cut);
      return kept.reduce((a, b) => a + b, 0) / kept.length;
    };
    const r = trimmedMean(gaps.replica);
    const cap = trimmedMean(gaps.capsule);
    console.log(
      `frame time, trimmed mean ms over ${gaps.replica.length} frames each: replica ${r.toFixed(1)}, capsule ${cap.toFixed(1)}, ratio ${(r / cap).toFixed(3)}; test body ${((Date.now() - began) / 1000).toFixed(1)} s`,
    );
    // the capsule run logs the failed load on purpose; nothing else may go wrong in either
    expect(replica.errors).toEqual([]);
    expect(capsule.errors.filter((e) => !/replica failed to load|Failed to load resource/.test(e))).toEqual([]);
    if (cap <= TARGET_MS) expect(r, 'replica mean frame (ms)').toBeLessThanOrEqual(TARGET_MS);
    else expect(r / cap, `replica ${r.toFixed(1)} ms a frame against the capsule's ${cap.toFixed(1)} ms`).toBeLessThanOrEqual(RATIO);
  } finally {
    for (const ctx of contexts) await ctx.close();
  }
});
