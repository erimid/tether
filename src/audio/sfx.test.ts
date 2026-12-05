import { describe, expect, it } from 'vitest';
import { nextLoopState } from './sfx';
import type { GameEvent } from '../rules/types';

const ev = (type: string): GameEvent => ({ type }) as unknown as GameEvent;
const off = { drone: false, alarm: false };

describe('nextLoopState', () => {
  it('starts and stops each loop independently', () => {
    expect(nextLoopState(off, [ev('linkLow')])).toEqual({ drone: true, alarm: false });
    expect(nextLoopState(off, [ev('pullAwayStart')])).toEqual({ drone: false, alarm: true });
    expect(nextLoopState({ drone: true, alarm: true }, [ev('linkRestored')])).toEqual({ drone: false, alarm: true });
    expect(nextLoopState({ drone: true, alarm: true }, [ev('pullAwayEnd')])).toEqual({ drone: true, alarm: false });
  });
  it('is idempotent and order-sensitive within a batch', () => {
    expect(nextLoopState(off, [ev('linkLow'), ev('linkLow')]).drone).toBe(true);
    expect(nextLoopState(off, [ev('linkLow'), ev('linkRestored')]).drone).toBe(false);
    expect(nextLoopState(off, [ev('linkRestored'), ev('linkLow')]).drone).toBe(true);
  });
  it('victory and defeat stop everything; other events change nothing', () => {
    const on = { drone: true, alarm: true };
    expect(nextLoopState(on, [ev('victory')])).toEqual(off);
    expect(nextLoopState(on, [ev('defeat')])).toEqual(off);
    expect(nextLoopState(on, [ev('hit')])).toEqual(on);
  });
});
