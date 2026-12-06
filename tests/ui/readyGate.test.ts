import { describe, it, expect, vi } from 'vitest';
import { createReadyGate } from '../../src/ui/readyGate';

// The title's start button waits on this gate (the replica model's load).

describe('ready gate', () => {
  it('is open at once when there is nothing to wait for', () => {
    const g = createReadyGate(undefined);
    expect(g.ready).toBe(true);
    const cb = vi.fn();
    g.onReady(cb);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('stays shut until the load succeeds, then runs the waiting callbacks once', async () => {
    let resolve!: () => void;
    const g = createReadyGate(new Promise<void>((r) => (resolve = r)));
    const cb = vi.fn();
    g.onReady(cb);
    await Promise.resolve();
    expect(g.ready).toBe(false);
    expect(cb).not.toHaveBeenCalled();
    resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(g.ready).toBe(true);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('opens on a failed load too, so play goes ahead with the capsule', async () => {
    let reject!: (e: unknown) => void;
    const g = createReadyGate(new Promise<void>((_, r) => (reject = r)));
    const cb = vi.fn();
    g.onReady(cb);
    reject(new Error('no model'));
    await Promise.resolve();
    await Promise.resolve();
    expect(g.ready).toBe(true);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('runs a late callback at once', async () => {
    const g = createReadyGate(Promise.resolve());
    await Promise.resolve();
    await Promise.resolve();
    const cb = vi.fn();
    g.onReady(cb);
    expect(cb).toHaveBeenCalledTimes(1);
  });
});
