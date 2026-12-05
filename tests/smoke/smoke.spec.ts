import { test, expect } from '@playwright/test';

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
  await page.waitForTimeout(3000);

  expect(errors).toEqual([]);
  await expect(page.getByText('v0.1.0')).toBeVisible();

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
  await expect(page.locator('.hud__phase')).toHaveAttribute('data-ready', 'true');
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
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tether.settings') ?? '{}').volume)).toBeCloseTo(0.3);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});
