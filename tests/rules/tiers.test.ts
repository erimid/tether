// Tier effects (link.json tierMods) and close dodges.
import { describe, it, expect } from 'vitest';
import { loadContent } from '../../src/content/index';
import { fixedNumbers } from './fixedNumbers';
import { createState, step } from '../../src/rules/step';
import { addDepth, updateLink } from '../../src/rules/link';
import { hurtPlayer, movePlayer } from '../../src/rules/movement';
import { updateWeapons } from '../../src/rules/weapons';
import { spawnEnemy, threatsTo } from '../../src/rules/enemies';
import type { Enemy, GameEvent, GameState, InputFrame, Vec2 } from '../../src/rules/types';

const content = fixedNumbers(loadContent());
const DT = 1 / 60;

function input(extra: Partial<InputFrame> = {}): InputFrame {
  return { move: { x: 0, z: 0 }, aim: { x: 30, z: 6 }, attack: false, dash: false, phase: false, ...extra };
}

/** Depth inside each tier. */
const AT = [20, 50, 70, 95] as const;

/** A fight in progress with no pillars, the player at `pos`, the link at `depth`. */
function fight(depth: number, pos: Vec2 = { x: 8, z: 6 }): GameState {
  const s = createState(content);
  s.arena.pillars = [];
  s.encounter.status = 'fighting';
  s.player.pos = { ...pos };
  addDepth(s, depth - s.link.depth, content);
  return s;
}

/** A rusher at `pos`, winding up its lunge along `aim` with `left` seconds of windup to go. */
function windingRusher(s: GameState, pos: Vec2, aim: Vec2, left: number): Enemy {
  const e = spawnEnemy(s, 'rusher', pos, content);
  e.state = 'windup';
  e.t = left;
  e.aimDir = { ...aim };
  e.hp = 1000;
  return e;
}

function runSteps(s: GameState, frames: number, make: (i: number) => InputFrame): GameEvent[] {
  const out: GameEvent[] = [];
  for (let i = 0; i < frames; i++) out.push(...step(s, make(i), DT, content));
  return out;
}

const count = (ev: GameEvent[], type: GameEvent['type']) => ev.filter((e) => e.type === type).length;

describe('tier effects', () => {
  it('tier 1 moves 12% faster than tier 0 over 1 s', () => {
    const walk = (depth: number) => {
      const s = fight(depth, { x: 2, z: 6 });
      for (let i = 0; i < 60; i++) movePlayer(s, input({ move: { x: 1, z: 0 } }), DT, content);
      return s.player.pos.x - 2;
    };
    const base = walk(AT[0]);
    expect(base).toBeCloseTo(6);
    expect(walk(AT[1])).toBeCloseTo(base * 1.12);
  });

  it('tier 2 takes 25% less damage from a 20-damage hit', () => {
    const s = fight(AT[2]);
    const ev = hurtPlayer(s, 20, undefined, content);
    expect(ev[0]).toEqual({ type: 'playerHurt', damage: 15 });
    expect(s.player.hp).toBe(85);
    // depth loss follows the damage actually taken
    expect(s.link.depth).toBeCloseTo(AT[2] - 0.6 * 15);
  });

  it('tier 2 regenerates 2 hp/s only while encounter is fighting', () => {
    const s = fight(AT[2]);
    s.player.hp = 50;
    for (let i = 0; i < 60; i++) updateLink(s, DT, content);
    expect(s.player.hp).toBeCloseTo(52);
    // never above the maximum
    s.player.hp = 99.5;
    for (let i = 0; i < 60; i++) updateLink(s, DT, content);
    expect(s.player.hp).toBe(100);
    // not between waves
    for (const status of ['intro', 'cleared'] as const) {
      const t = fight(AT[2]);
      t.player.hp = 50;
      t.encounter.status = status;
      t.link.depth = 80; // keep it in tier 2 while it settles toward the baseline
      for (let i = 0; i < 60; i++) updateLink(t, DT, content);
      expect(t.link.tier).toBe(2);
      expect(t.player.hp).toBe(50);
    }
    // nor at tier 1, nor when dead
    const u = fight(AT[1]);
    u.player.hp = 50;
    for (let i = 0; i < 60; i++) updateLink(u, DT, content);
    expect(u.player.hp).toBe(50);
    const dead = fight(AT[2]);
    dead.player.hp = 0;
    for (let i = 0; i < 60; i++) updateLink(dead, DT, content);
    expect(dead.player.hp).toBe(0);
  });

  it('tier 2 finisher deals 18 × 1.3', () => {
    const finisher = (depth: number) => {
      const s = fight(depth);
      const e = spawnEnemy(s, 'rusher', { x: 9.2, z: 6 }, content);
      e.state = 'chase';
      e.hp = 1000;
      const hits: number[] = [];
      for (let i = 0; i < 30; i++) {
        for (const ev of updateWeapons(s, input({ attack: true }), DT, content)) if (ev.type === 'hit') hits.push(ev.damage);
      }
      return hits;
    };
    expect(finisher(AT[0])).toEqual([10, 10, 18]);
    const deep = finisher(AT[2]);
    expect(deep.slice(0, 2)).toEqual([10, 10]);
    expect(deep[2]).toBeCloseTo(18 * 1.3);
  });

  it('attack speed scales betweenHits and recovery', () => {
    for (const tier of [0, 1, 2, 3] as const) {
      const s = fight(AT[tier]);
      const k = content.link.tierMods[tier].attackSpeed;
      updateWeapons(s, input({ attack: true }), DT, content);
      expect(s.player.combo.cooldown).toBeCloseTo(0.12 / k);
      s.player.combo.cooldown = 0;
      updateWeapons(s, input({ attack: true }), DT, content);
      s.player.combo.cooldown = 0;
      updateWeapons(s, input({ attack: true }), DT, content);
      expect(s.player.combo.step).toBe(3);
      expect(s.player.combo.cooldown).toBeCloseTo(0.35 / k);
    }
  });

  it('base content is never changed by the multipliers', () => {
    const s = fight(AT[3]);
    runSteps(s, 30, () => input({ attack: true, move: { x: 1, z: 0 } }));
    expect(content.player.speed).toBe(6);
    expect(content.weapons.arcCutter.betweenHits).toBe(0.12);
    expect(content.weapons.arcCutter.damage).toEqual([10, 10, 18]);
  });
});

describe('threatsTo', () => {
  it('lists a winding-up lunge with its time left and whether the player is in its lane', () => {
    const s = fight(AT[0], { x: 7, z: 6 });
    const e = windingRusher(s, { x: 5, z: 6 }, { x: 1, z: 0 }, 0.3);
    expect(threatsTo(s, content)).toEqual([{ id: e.id, remaining: 0.3, hits: true }]);
    s.player.pos = { x: 7, z: 9 };
    expect(threatsTo(s, content)).toEqual([{ id: e.id, remaining: 0.3, hits: false }]);
    e.state = 'chase';
    expect(threatsTo(s, content)).toEqual([]);
  });

  it('lists a bolt in flight that will hit the player', () => {
    const s = fight(AT[0], { x: 8, z: 6 });
    s.projectiles.push({ id: 99, pos: { x: 5, z: 6 }, vel: { x: 9, z: 0 }, damage: 5, life: 2, radius: 0.15 });
    const [t] = threatsTo(s, content);
    expect(t.id).toBe(99);
    expect(t.hits).toBe(true);
    expect(t.remaining).toBeCloseTo((3 - 0.55) / 9);
    s.projectiles[0].vel = { x: -9, z: 0 };
    expect(threatsTo(s, content)).toEqual([{ id: 99, remaining: expect.any(Number), hits: false }]);
  });
});

describe('close dodge', () => {
  const DASH_AWAY = { x: 0, z: 1 };

  it('dash out of a rusher lunge in its last 0.15 s emits closeDodge and +10 depth', () => {
    const s = fight(AT[0], { x: 7, z: 6 });
    windingRusher(s, { x: 5, z: 6 }, { x: 1, z: 0 }, 0.12);
    const before = s.link.depth;
    const ev = runSteps(s, 30, (i) => input({ dash: i === 0, move: i === 0 ? DASH_AWAY : { x: 0, z: 0 } }));
    expect(count(ev, 'playerHurt')).toBe(0);
    const dodges = ev.filter((e) => e.type === 'closeDodge');
    expect(dodges).toHaveLength(1);
    expect(dodges[0]).toEqual({ type: 'closeDodge', pos: expect.objectContaining({ x: expect.any(Number), z: expect.any(Number) }) });
    expect(s.link.depth).toBeCloseTo(before + 10);
  });

  it('dash 0.5 s before the lunge lands is not a close dodge', () => {
    const s = fight(AT[0], { x: 7, z: 6 });
    windingRusher(s, { x: 5, z: 6 }, { x: 1, z: 0 }, 0.5);
    const before = s.link.depth;
    const ev = runSteps(s, 60, (i) => input({ dash: i === 0, move: i === 0 ? DASH_AWAY : { x: 0, z: 0 } }));
    expect(count(ev, 'playerHurt')).toBe(0);
    expect(count(ev, 'closeDodge')).toBe(0);
    expect(s.link.depth).toBe(before);
  });

  it('walking out of range is not a close dodge', () => {
    const s = fight(AT[0], { x: 7, z: 5.4 });
    windingRusher(s, { x: 5, z: 6 }, { x: 1, z: 0 }, 0.12);
    const ev = runSteps(s, 40, () => input({ move: { x: 0, z: -1 } }));
    expect(count(ev, 'playerHurt')).toBe(0);
    expect(count(ev, 'closeDodge')).toBe(0);
  });

  it('a dash that still gets hit is not a close dodge', () => {
    const s = fight(AT[0], { x: 7, z: 11.6 });
    windingRusher(s, { x: 5, z: 11.6 }, { x: 1, z: 0 }, 0.14);
    // dash into the wall: the player stays in the lane, the dash's invulnerability runs out and the lunge lands
    const ev = runSteps(s, 40, (i) => input({ dash: i === 0, move: i === 0 ? DASH_AWAY : { x: 0, z: 0 } }));
    expect(count(ev, 'playerHurt')).toBe(1);
    expect(count(ev, 'closeDodge')).toBe(0);
  });

  it('dashing when the attack would not have hit anyway is not a close dodge', () => {
    const s = fight(AT[0], { x: 7, z: 9 });
    windingRusher(s, { x: 5, z: 6 }, { x: 1, z: 0 }, 0.1);
    const ev = runSteps(s, 40, (i) => input({ dash: i === 0, move: i === 0 ? DASH_AWAY : { x: 0, z: 0 } }));
    expect(count(ev, 'closeDodge')).toBe(0);
  });

  it('one closeDodge per attack', () => {
    const s = fight(AT[2], { x: 7, z: 6 });
    windingRusher(s, { x: 5, z: 6 }, { x: 1, z: 0 }, 0.12);
    const before = s.link.depth;
    // dash, then a phase step away while the same lunge is still coming
    const ev = runSteps(s, 40, (i) =>
      input({ dash: i === 0, move: i === 0 ? DASH_AWAY : { x: 0, z: 0 }, phase: i === 2, aim: { x: 7, z: 30 } }),
    );
    expect(count(ev, 'phase')).toBe(1);
    expect(count(ev, 'closeDodge')).toBe(1);
    expect(s.link.depth).toBeCloseTo(before + 10);
  });

  it('a phase step out of a lunge counts too', () => {
    const s = fight(AT[2], { x: 7, z: 6 });
    windingRusher(s, { x: 5, z: 6 }, { x: 1, z: 0 }, 0.1);
    const ev = runSteps(s, 40, (i) => input({ phase: i === 0, aim: { x: 7, z: 30 } }));
    expect(count(ev, 'closeDodge')).toBe(1);
  });

  it('a dodge started during a point-blank shooter windup follows the bolt it fires', () => {
    const s = fight(AT[0], { x: 7, z: 6 });
    const e = spawnEnemy(s, 'shooter', { x: 5.8, z: 6 }, content);
    e.state = 'windup';
    e.t = 0.02;
    expect(threatsTo(s, content)[0].remaining).toBeLessThanOrEqual(content.link.closeDodgeWindow);
    const ev = runSteps(s, 30, (i) => input({ dash: i === 0, move: i === 0 ? DASH_AWAY : { x: 0, z: 0 } }));
    expect(count(ev, 'shot')).toBe(1);
    expect(count(ev, 'playerHurt')).toBe(0);
    expect(count(ev, 'closeDodge')).toBe(1);
    expect(s.player.dodging).toEqual([]);
  });

  it('dashing out of the way of a bolt just before it lands is a close dodge', () => {
    const s = fight(AT[0], { x: 8, z: 6 });
    s.projectiles.push({ id: 99, pos: { x: 7, z: 6 }, vel: { x: 9, z: 0 }, damage: 5, life: 2, radius: 0.15 });
    const ev = runSteps(s, 30, (i) => input({ dash: i === 0, move: i === 0 ? DASH_AWAY : { x: 0, z: 0 } }));
    expect(count(ev, 'playerHurt')).toBe(0);
    expect(count(ev, 'closeDodge')).toBe(1);
  });
});
