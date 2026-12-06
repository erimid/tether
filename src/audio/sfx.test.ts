import { describe, expect, it } from 'vitest';
import { nextLoopState } from './sfx';
import type { GameEvent } from '../rules/types';

const ev = (type: string): GameEvent => ({ type }) as unknown as GameEvent;
const off = { alarm: false };
const on = { alarm: true };

describe('nextLoopState', () => {
  it('the pull-away alarm starts and stops with the pull-away', () => {
    expect(nextLoopState(off, [ev('pullAwayStart')])).toEqual(on);
    expect(nextLoopState(on, [ev('pullAwayEnd')])).toEqual(off);
  });
  it('is idempotent and order-sensitive within a batch', () => {
    expect(nextLoopState(off, [ev('pullAwayStart'), ev('pullAwayStart')])).toEqual(on);
    expect(nextLoopState(off, [ev('pullAwayStart'), ev('pullAwayEnd')])).toEqual(off);
    expect(nextLoopState(off, [ev('pullAwayEnd'), ev('pullAwayStart')])).toEqual(on);
  });
  it('victory and defeat stop it; other events (tier changes included) change nothing', () => {
    expect(nextLoopState(on, [ev('victory')])).toEqual(off);
    expect(nextLoopState(on, [ev('defeat')])).toEqual(off);
    expect(nextLoopState(on, [ev('hit'), ev('tierDown')])).toEqual(on);
    expect(nextLoopState(off, [ev('tierUp')])).toEqual(off);
  });
});
