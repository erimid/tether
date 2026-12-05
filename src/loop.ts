// Fixed-timestep game loop: the rules always advance in 1/60 s steps,
// whatever the display's frame rate. A long gap (tab away and back) is
// clamped to 0.25 s of catch-up so nothing teleports or dies off-screen.

export const STEP = 1 / 60;
export const MAX_FRAME = 0.25;

/**
 * Pure accumulator: given the leftover time `acc` and this frame's duration
 * (seconds), returns how many fixed steps to run and the new leftover.
 */
export function advance(acc: number, frameDt: number, step = STEP, maxFrame = MAX_FRAME): { steps: number; acc: number } {
  const total = acc + Math.min(Math.max(frameDt, 0), maxFrame);
  // tiny epsilon so 0.1 s counts as 6 steps despite floating-point error
  const steps = Math.floor(total / step + 1e-9);
  return { steps, acc: Math.max(0, total - steps * step) };
}

export interface LoopClock {
  /** current time in milliseconds */
  now: () => number;
  raf: (cb: (t: number) => void) => number;
  cancel: (handle: number) => void;
}

const browserClock = (): LoopClock => ({
  now: () => performance.now(),
  raf: (cb) => requestAnimationFrame(cb),
  cancel: (h) => cancelAnimationFrame(h),
});

/**
 * Starts the loop. `update(dt)` runs once per fixed step; `render(alpha)` runs
 * once per display frame, with alpha (0..1) = how far into the next step we are.
 * Returns stop().
 */
export function startLoop(
  update: (dt: number) => void,
  render: (alpha: number) => void,
  clock: LoopClock = browserClock(),
): () => void {
  let last = clock.now();
  let acc = 0;
  let running = true;
  let handle = 0;

  const frame = (): void => {
    if (!running) return;
    const now = clock.now();
    const r = advance(acc, (now - last) / 1000);
    last = now;
    acc = r.acc;
    for (let i = 0; i < r.steps; i++) update(STEP);
    render(Math.min(acc / STEP, 0.999999));
    handle = clock.raf(frame);
  };
  handle = clock.raf(frame);

  return () => {
    running = false;
    clock.cancel(handle);
  };
}
