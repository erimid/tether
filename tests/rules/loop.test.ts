import { describe, it, expect } from 'vitest';
import { advance, startLoop, STEP, MAX_FRAME } from '../../src/loop';

describe('loop', () => {
  it('fixed steps at 60Hz', () => {
    expect(STEP).toBeCloseTo(1 / 60);
    expect(advance(0, 0.1).steps).toBe(6);
  });

  it('caps catch-up', () => {
    expect(MAX_FRAME).toBe(0.25);
    const r = advance(0, 5);
    expect(r.steps).toBe(15);
    expect(r.acc).toBeCloseTo(0, 9);
  });

  it('carries leftover time between frames', () => {
    let acc = 0;
    let total = 0;
    for (let i = 0; i < 10; i++) {
      const r = advance(acc, 0.01); // 100 Hz display
      acc = r.acc;
      total += r.steps;
    }
    expect(total).toBe(6); // 0.1 s in total
    expect(acc).toBeGreaterThanOrEqual(0);
    expect(acc).toBeLessThan(STEP);
  });

  it('ignores negative frame times', () => {
    expect(advance(0, -1)).toEqual({ steps: 0, acc: 0 });
  });

  it('startLoop drives update and render from an injected clock, and stops', () => {
    let now = 1000;
    const frames: ((t: number) => void)[] = [];
    let updates = 0;
    const dts: number[] = [];
    const alphas: number[] = [];
    const stop = startLoop(
      (dt) => { updates++; dts.push(dt); },
      (alpha) => { alphas.push(alpha); },
      {
        now: () => now,
        raf: (cb) => { frames.push(cb); return frames.length; },
        cancel: () => { frames.length = 0; },
      },
    );
    const tick = (ms: number) => { now += ms; const cb = frames.shift(); cb?.(now); };
    tick(100);
    expect(updates).toBe(6);
    tick(5000); // tab away and back
    expect(updates).toBe(21);
    expect(dts.every((d) => d === STEP)).toBe(true);
    expect(alphas.every((a) => a >= 0 && a < 1)).toBe(true);
    stop();
    tick(100);
    expect(updates).toBe(21);
  });
});
