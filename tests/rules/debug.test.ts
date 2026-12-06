import { describe, it, expect } from 'vitest';
import { loadContent } from '../../src/content/index';
import { fixedNumbers } from './fixedNumbers';
import { createState, step } from '../../src/rules/step';
import { debugJumpTo, debugKillAll, debugSetDepth, debugSetHp, debugSpawn, syncTuning } from '../../src/rules/debug';
import { startPullAway } from '../../src/rules/link';
import type { InputFrame } from '../../src/rules/types';

const idle: InputFrame = { move: { x: 0, z: 0 }, aim: { x: 0, z: 0 }, attack: false, dash: false, phase: false };

describe('debug actions', () => {
  it('spawns inside the arena and clear of pillars', () => {
    const c = fixedNumbers(loadContent());
    const s = createState(c);
    debugSpawn(s, 'elite', { x: -5, z: 999 }, c);
    const pl = s.arena.pillars[0];
    debugSpawn(s, 'rusher', { ...pl.pos }, c);
    for (const e of s.enemies) {
      expect(e.pos.x).toBeGreaterThanOrEqual(e.radius - 1e-9);
      expect(e.pos.x).toBeLessThanOrEqual(s.arena.w - e.radius + 1e-9);
      expect(e.pos.z).toBeGreaterThanOrEqual(e.radius - 1e-9);
      expect(e.pos.z).toBeLessThanOrEqual(s.arena.d - e.radius + 1e-9);
      for (const p of s.arena.pillars) expect(Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z)).toBeGreaterThanOrEqual(p.r + e.radius - 1e-9);
    }
  });

  it('kill all emits enemyDied for each live enemy and the encounter then clears', () => {
    const c = fixedNumbers(loadContent());
    const s = createState(c);
    for (let i = 0; i < 200 && s.encounter.status !== 'fighting'; i++) step(s, idle, 1 / 60, c);
    expect(s.enemies.length).toBeGreaterThan(0);
    const n = s.enemies.length;
    s.projectiles.push({ id: 999, pos: { x: 1, z: 1 }, vel: { x: 0, z: 0 }, damage: 1, life: 1, radius: 0.1 });
    const ev = debugKillAll(s);
    expect(ev.filter((e) => e.type === 'enemyDied')).toHaveLength(n);
    expect(s.projectiles).toHaveLength(0);
    const after = step(s, idle, 1 / 60, c);
    expect(after.some((e) => e.type === 'encounterCleared')).toBe(true);
  });

  it('jump to encounter N spawns it on the next step, even after a defeat', () => {
    const c = fixedNumbers(loadContent());
    const s = createState(c);
    s.player.hp = 0;
    step(s, idle, 1 / 60, c);
    expect(s.encounter.status).toBe('defeat');
    debugJumpTo(s, 3, c);
    const ev = step(s, idle, 1 / 60, c);
    expect(ev).toContainEqual({ type: 'encounterStart', index: 3 });
    expect(s.player.hp).toBe(s.player.maxHp);
    debugJumpTo(s, 99, c);
    expect(s.encounter.index).toBe(c.encounters.list.length - 1);
  });

  it('HP and depth sliders clamp; the depth slider returns tier events', () => {
    const c = fixedNumbers(loadContent());
    const s = createState(c);
    debugSetHp(s, 9999);
    expect(s.player.hp).toBe(s.player.maxHp);
    expect(debugSetDepth(s, 95, c)).toEqual([
      { type: 'tierUp', tier: 1 },
      { type: 'tierUp', tier: 2 },
      { type: 'tierUp', tier: 3 },
    ]);
    expect(debugSetDepth(s, 999, c)).toEqual([]);
    expect(s.link.depth).toBe(100);
    debugSetDepth(s, -3, c);
    expect(s.link.depth).toBe(0);
    expect(s.link.tier).toBe(0);
  });

  it('a debug jump puts the link back at the baseline, tier 0, with no pull-away', () => {
    const c = fixedNumbers(loadContent());
    const s = createState(c);
    debugSetDepth(s, 95, c);
    startPullAway(s, 10);
    const ev = debugJumpTo(s, 2, c);
    expect(ev).toEqual([{ type: 'tierDown', tier: 2 }, { type: 'tierDown', tier: 1 }, { type: 'tierDown', tier: 0 }, { type: 'pullAwayEnd' }]);
    expect(s.link).toEqual({ depth: 20, tier: 0, pullAway: 0 });
  });

  it('tuning link.max and the tier thresholds applies at once (depth clamped, tier follows)', () => {
    const c = fixedNumbers(loadContent());
    const s = createState(c);
    debugSetDepth(s, 80, c);
    expect(s.link.tier).toBe(2);
    c.link.max = 60;
    expect(syncTuning(s, c)).toEqual([{ type: 'tierDown', tier: 1 }]);
    expect(s.link.depth).toBe(60);
    c.link.max = 100;
    c.link.tiers = [10, 20, 30];
    expect(syncTuning(s, c)).toEqual([{ type: 'tierUp', tier: 2 }, { type: 'tierUp', tier: 3 }]);
  });
});
