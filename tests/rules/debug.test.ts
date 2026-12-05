import { describe, it, expect } from 'vitest';
import { loadContent } from '../../src/content/index';
import { createState, step } from '../../src/rules/step';
import { debugJumpTo, debugKillAll, debugSetHp, debugSetLink, debugSpawn, syncTuning } from '../../src/rules/debug';
import { updateLink } from '../../src/rules/link';
import type { InputFrame } from '../../src/rules/types';

const idle: InputFrame = { move: { x: 0, z: 0 }, aim: { x: 0, z: 0 }, attack: false, dash: false, phase: false };

describe('debug actions', () => {
  it('spawns inside the arena and clear of pillars', () => {
    const c = loadContent();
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
    const c = loadContent();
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
    const c = loadContent();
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

  it('HP and link sliders clamp', () => {
    const c = loadContent();
    const s = createState(c);
    debugSetHp(s, 9999);
    expect(s.player.hp).toBe(s.player.maxHp);
    debugSetLink(s, -3);
    expect(s.link.value).toBe(0);
  });

  it('tuning link.max applies at once (state copy synced, value clamped)', () => {
    const c = loadContent();
    const s = createState(c);
    c.link.max = 60;
    syncTuning(s, c);
    expect(s.link.max).toBe(60);
    expect(s.link.value).toBe(60);
    c.link.max = 150;
    syncTuning(s, c);
    for (let i = 0; i < 60 * 20; i++) updateLink(s, 1 / 60, c);
    expect(s.link.value).toBeCloseTo(150);
  });
});
