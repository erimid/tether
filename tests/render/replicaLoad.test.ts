import { describe, it, expect, vi, afterEach } from 'vitest';
import { REPLICA_LOAD_TIMEOUT_MS, withDeadline } from '../../src/render/replica/load';
import { createReadyGate } from '../../src/ui/readyGate';

// A stalled model request must not keep the title on "Loading…" forever: the
// load gives up after a deadline, the error is logged, and play goes ahead with
// the capsule (the ready gate opens on a failure).

afterEach(() => vi.useRealTimers());

describe('replica load deadline', () => {
  it('waits about 25 s', () => {
    expect(REPLICA_LOAD_TIMEOUT_MS).toBe(25_000);
  });

  it('passes a load that finishes in time straight through', async () => {
    await expect(withDeadline(Promise.resolve('model'), 1000)).resolves.toBe('model');
  });

  it('a stalled load rejects at the deadline, and the gate opens with the capsule', async () => {
    vi.useFakeTimers();
    const errors: unknown[] = [];
    const apply = vi.fn();
    const ready = withDeadline(new Promise<string>(() => {}), REPLICA_LOAD_TIMEOUT_MS)
      .then(apply)
      .catch((e: unknown) => {
        errors.push(e);
      });
    const gate = createReadyGate(ready);
    await vi.advanceTimersByTimeAsync(REPLICA_LOAD_TIMEOUT_MS - 1);
    expect(gate.ready).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(gate.ready).toBe(true);
    expect(apply).not.toHaveBeenCalled();
    expect(String(errors[0])).toMatch(/timed out/);
  });

  it('a load that arrives after the deadline is ignored, and a late failure is not unhandled', async () => {
    vi.useFakeTimers();
    let resolve!: (v: string) => void;
    const apply = vi.fn();
    const out = withDeadline(new Promise<string>((r) => (resolve = r)), 100).then(apply, () => 'gave up');
    await vi.advanceTimersByTimeAsync(100);
    await expect(out).resolves.toBe('gave up');
    resolve('late model');
    await vi.advanceTimersByTimeAsync(0);
    expect(apply).not.toHaveBeenCalled();
    // a late rejection is swallowed (vitest fails the run on an unhandled rejection)
    let reject!: (e: unknown) => void;
    void withDeadline(new Promise<string>((_, r) => (reject = r)), 10).catch(() => {});
    await vi.advanceTimersByTimeAsync(10);
    reject(new Error('late failure'));
    await vi.advanceTimersByTimeAsync(0);
  });

  it('clears its timer when the load settles first', async () => {
    vi.useFakeTimers();
    await withDeadline(Promise.resolve(1), 1000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
