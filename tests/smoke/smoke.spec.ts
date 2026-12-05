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
