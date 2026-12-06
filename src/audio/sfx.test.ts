import { describe, expect, it } from 'vitest';
import { nextLoopState, soundFor, tierTone } from './sfx';
import { RELIC_SOUNDS } from '../content/index';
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

describe('soundFor', () => {
  const at = { x: 0, z: 0 };
  const relicNames: readonly string[] = RELIC_SOUNDS;
  it("the relic's guard and counter have sounds of their own", () => {
    expect(soundFor({ type: 'relicGuard', pos: at, from: at })).toBe('relicGuard');
    expect(soundFor({ type: 'relicCounter', targetId: 1, from: at, to: at })).toBe('relicCounter');
  });
  it("a relic hit or kill never plays the player's hit or kill sound", () => {
    expect(soundFor({ type: 'hit', targetId: 1, damage: 20, pos: at })).toBe('hit');
    expect(soundFor({ type: 'hit', targetId: 1, damage: 20, pos: at, relic: true })).toBeNull();
    expect(soundFor({ type: 'enemyDied', id: 1, kind: 'rusher', pos: at })).toBe('kill');
    expect(soundFor({ type: 'enemyDied', id: 1, kind: 'rusher', pos: at, relic: true })).toBe('relicKill');
  });
  it('nothing the player or an enemy does plays a relic sound', () => {
    const others: GameEvent[] = [
      { type: 'swing', step: 3 },
      { type: 'hit', targetId: 1, damage: 1, pos: at, finisher: true },
      { type: 'enemyDied', id: 1, kind: 'elite', pos: at, phase: true },
      { type: 'playerHurt', damage: 1 },
      { type: 'dash' },
      { type: 'phase', from: at, to: at },
      { type: 'phaseDenied' },
      { type: 'closeDodge', pos: at },
      { type: 'tierUp', tier: 3 },
      { type: 'tierDown', tier: 2 },
      { type: 'shot', id: 1 },
      { type: 'encounterCleared', index: 0 },
      { type: 'victory' },
      { type: 'defeat' },
    ];
    for (const e of others) expect(relicNames).not.toContain(soundFor(e));
  });
  it('a close dodge has its own sound, not the dash', () => {
    expect(soundFor({ type: 'closeDodge', pos: at })).toBe('closeDodge');
    expect(soundFor({ type: 'dash' })).toBe('dash');
  });
});

describe('tierTone', () => {
  it('one tone per batch: the last tier change wins', () => {
    expect(tierTone([ev('hit')])).toBeNull();
    expect(tierTone([{ type: 'tierUp', tier: 2 }])).toEqual({ up: true, index: 1 });
    expect(tierTone([{ type: 'tierDown', tier: 0 }])).toEqual({ up: false, index: 0 });
    // the between-wave settle falls quietly, but rises still sound
    expect(tierTone([{ type: 'tierDown', tier: 0 }], true)).toBeNull();
    expect(tierTone([{ type: 'tierUp', tier: 1 }], true)).toEqual({ up: true, index: 0 });
    // a debug jump from tier 0 to 3 crosses three thresholds in one step
    expect(tierTone([{ type: 'tierUp', tier: 1 }, { type: 'tierUp', tier: 2 }, { type: 'tierUp', tier: 3 }])).toEqual({ up: true, index: 2 });
  });
});
