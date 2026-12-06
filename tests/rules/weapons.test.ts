import { describe, it, expect } from 'vitest';
import { loadContent } from '../../src/content/index';
import { fixedNumbers } from './fixedNumbers';
import { createState, step } from '../../src/rules/step';
import { updateWeapons, damageEnemy } from '../../src/rules/weapons';
import type { Enemy, GameEvent, GameState, InputFrame, Vec2 } from '../../src/rules/types';

const shipped = loadContent();
const content = fixedNumbers(loadContent());
const DT = 1 / 60;

function input(aim: Vec2, extra: Partial<InputFrame> = {}): InputFrame {
  return { move: { x: 0, z: 0 }, aim, attack: false, dash: false, phase: false, ...extra };
}

/** Link depth used by the phase step tests: Deep (tier 2), where phase step is available. */
const DEEP = 70;

/** A state with no pillars, the player at `pos`, the link at DEEP. */
function clearState(pos: Vec2 = { x: 8, z: 6 }): GameState {
  const s = createState(content);
  s.arena.pillars = [];
  s.player.pos = { ...pos };
  s.link.depth = DEEP;
  s.link.tier = 2;
  return s;
}

/** Like clearState, but the link at the baseline (tier 0): the arc cutter's plain numbers, no tier bonuses. */
function humanState(pos: Vec2 = { x: 8, z: 6 }): GameState {
  const s = clearState(pos);
  s.link.depth = content.link.baseline;
  s.link.tier = 0;
  return s;
}

function addEnemy(s: GameState, pos: Vec2, extra: Partial<Enemy> = {}): Enemy {
  const e: Enemy = {
    id: s.nextId++,
    kind: 'rusher',
    pos: { ...pos },
    hp: 1000,
    maxHp: 1000,
    radius: 0.4,
    state: 'chase',
    t: 0,
    aimDir: { x: 1, z: 0 },
    ...extra,
  };
  s.enemies.push(e);
  return e;
}

/** Runs updateWeapons for `frames` fixed steps; returns events tagged with the frame they happened on. */
function run(s: GameState, frames: number, make: (i: number) => InputFrame): { frame: number; e: GameEvent }[] {
  const out: { frame: number; e: GameEvent }[] = [];
  for (let i = 0; i < frames; i++) {
    s.time += DT;
    for (const e of updateWeapons(s, make(i), DT, content)) out.push({ frame: i, e });
  }
  return out;
}

const RIGHT = { x: 30, z: 6 }; // aim far to +x from the usual player spawn
const swings = (ev: { e: GameEvent }[]) =>
  ev.flatMap(({ e }) => (e.type === 'swing' ? [e.step] : []));
const hits = (ev: { e: GameEvent }[]) =>
  ev.flatMap(({ e }) => (e.type === 'hit' ? [e] : []));

describe('weapons content', () => {
  it('weapons.json has the starting values', () => {
    expect(shipped.weapons).toEqual({
      arcCutter: {
        damage: [10, 10, 18],
        arcDeg: 110,
        range: 1.6,
        betweenHits: 0.12,
        chainWindow: 0.45,
        recovery: 0.35,
        finisherKnockback: 1.5,
      },
      phaseStep: { distance: 5, damage: 30, pathRadius: 0.8, invuln: 0.25, cooldown: 5, minTravel: 1 },
    });
  });

  it('loadContent names weapons.json and the missing field', () => {
    const w = JSON.parse(JSON.stringify(content.weapons)) as { phaseStep: Record<string, unknown> };
    delete w.phaseStep.cooldown;
    expect(() => loadContent({ weapons: w })).toThrow(/weapons\.json.*phaseStep\.cooldown/);
  });

  it('loadContent rejects a combo that is not exactly 3 hits', () => {
    const w = JSON.parse(JSON.stringify(content.weapons)) as { arcCutter: { damage: number[] } };
    w.arcCutter.damage = [10, 10];
    expect(() => loadContent({ weapons: w })).toThrow(/weapons\.json.*arcCutter\.damage/);
  });
});

describe('arc cutter', () => {
  it('combo deals 10,10,18 in sequence', () => {
    const s = humanState();
    const e = addEnemy(s, { x: 9.2, z: 6 });
    const ev = run(s, 30, () => input(RIGHT, { attack: true }));
    expect(swings(ev)).toEqual([1, 2, 3]);
    expect(hits(ev).map((h) => h.damage)).toEqual([10, 10, 18]);
    expect(hits(ev).every((h) => h.targetId === e.id)).toBe(true);
    expect(e.hp).toBe(1000 - 38);
  });

  it('holding attack for 1s swings 1,2,3, recovers, then starts again; never more than one swing per gap', () => {
    const s = humanState();
    const ev = run(s, 60, () => input(RIGHT, { attack: true }));
    const sw = ev.filter(({ e }) => e.type === 'swing');
    expect(swings(ev)).toEqual([1, 2, 3, 1, 2, 3]);
    const times = sw.map(({ frame }) => frame * DT);
    for (let i = 1; i < times.length; i++) {
      const gap = times[i] - times[i - 1];
      const afterFinisher = swings(ev)[i - 1] === 3;
      expect(gap).toBeGreaterThanOrEqual((afterFinisher ? 0.35 : 0.12) - 1e-9);
      expect(gap).toBeLessThan((afterFinisher ? 0.35 : 0.12) + DT + 1e-9);
    }
  });

  it('holding attack for 0.5s gives exactly hits 1,2,3 then recovery', () => {
    const s = humanState();
    const ev = run(s, 30, () => input(RIGHT, { attack: true }));
    expect(swings(ev)).toEqual([1, 2, 3]);
  });

  it('a tap during the between-hits gap is buffered and lands when the gap ends', () => {
    const s = humanState();
    const ev = run(s, 30, (i) => input(RIGHT, { attack: i === 0 || i === 3 }));
    const sw = ev.filter(({ e }) => e.type === 'swing');
    expect(swings(ev)).toEqual([1, 2]);
    expect(sw[1].frame * DT).toBeGreaterThanOrEqual(0.12 - 1e-9);
    expect(sw[1].frame * DT).toBeLessThan(0.12 + DT);
  });

  it('a tap during recovery after hit 3 is dropped', () => {
    const s = humanState();
    // hits at frames 0, 8, 16; tap at frame 20 is inside the 0.35s recovery
    const ev = run(s, 60, (i) => input(RIGHT, { attack: i === 0 || i === 8 || i === 16 || i === 20 }));
    expect(swings(ev)).toEqual([1, 2, 3]);
  });

  it('combo resets after 0.45s idle', () => {
    const s = humanState();
    // hit 1, wait 0.5s, press again: starts over at hit 1
    const late = run(s, 40, (i) => input(RIGHT, { attack: i === 0 || i === 30 }));
    expect(swings(late)).toEqual([1, 1]);
    // control: pressing again after 0.3s chains into hit 2
    const s2 = humanState();
    const soon = run(s2, 40, (i) => input(RIGHT, { attack: i === 0 || i === 18 }));
    expect(swings(soon)).toEqual([1, 2]);
  });

  it('swing only hits enemies inside 110° arc and 1.6u', () => {
    const s = humanState({ x: 8, z: 6 });
    const at = (deg: number, dist: number) => ({
      x: 8 + dist * Math.cos((deg * Math.PI) / 180),
      z: 6 + dist * Math.sin((deg * Math.PI) / 180),
    });
    const ahead = addEnemy(s, at(0, 1.2));
    const edge50 = addEnemy(s, at(50, 1.5));
    const edgeNeg50 = addEnemy(s, at(-50, 1.5));
    const out60 = addEnemy(s, at(60, 1.2));
    const behind = addEnemy(s, at(180, 1.0));
    // range is measured to the enemy's edge: 1.9 - 0.4 = 1.5 is in reach, 2.1 - 0.4 = 1.7 is not
    const reach = addEnemy(s, at(10, 1.9));
    const tooFar = addEnemy(s, at(-10, 2.1));
    const ev = run(s, 1, () => input(RIGHT, { attack: true }));
    const hitIds = hits(ev).map((h) => h.targetId).sort();
    expect(hitIds).toEqual([ahead.id, edge50.id, edgeNeg50.id, reach.id].sort());
    for (const e of [out60, behind, tooFar]) expect(e.hp).toBe(1000);
  });

  it('swings toward the aim point, not a stale facing', () => {
    const s = humanState();
    s.player.facing = { x: 1, z: 0 };
    const left = addEnemy(s, { x: 6.8, z: 6 });
    const right = addEnemy(s, { x: 9.2, z: 6 });
    run(s, 1, () => input({ x: 0, z: 6 }, { attack: true }));
    expect(left.hp).toBe(990);
    expect(right.hp).toBe(1000);
  });

  it('no double hit per swing', () => {
    const s = humanState();
    const e = addEnemy(s, { x: 9.2, z: 6 });
    // one swing, then 0.4s of nothing: exactly one hit
    const ev = run(s, 25, (i) => input(RIGHT, { attack: i === 0 }));
    expect(hits(ev)).toHaveLength(1);
    expect(e.hp).toBe(990);
  });

  it('does not hit dead or spawning enemies', () => {
    const s = humanState();
    const dead = addEnemy(s, { x: 9.2, z: 6 }, { state: 'dead', hp: 0 });
    const spawning = addEnemy(s, { x: 9.2, z: 6.3 }, { state: 'spawning' });
    const ev = run(s, 1, () => input(RIGHT, { attack: true }));
    expect(hits(ev)).toHaveLength(0);
    expect(dead.hp).toBe(0);
    expect(spawning.hp).toBe(1000);
  });

  it('hit 3 knocks enemies back 1.5u away from the player; hits 1 and 2 do not', () => {
    const s = humanState();
    const e = addEnemy(s, { x: 9.2, z: 6 });
    run(s, 16, () => input(RIGHT, { attack: true })); // hits 1 and 2
    expect(e.pos).toEqual({ x: 9.2, z: 6 });
    run(s, 1, () => input(RIGHT, { attack: true })); // hit 3
    expect(e.pos.x).toBeCloseTo(10.7);
    expect(e.pos.z).toBeCloseTo(6);
  });

  it('knockback stops at the arena edge and at a pillar edge', () => {
    const s = humanState({ x: 14, z: 6 });
    const wall = addEnemy(s, { x: 15.1, z: 6 });
    run(s, 17, () => input({ x: 30, z: 6 }, { attack: true }));
    expect(wall.pos.x).toBeCloseTo(16 - 0.4);

    const s2 = humanState({ x: 8, z: 6 });
    s2.arena.pillars = [{ pos: { x: 10.5, z: 6 }, r: 0.8 }];
    const p = addEnemy(s2, { x: 9.2, z: 6 });
    run(s2, 17, () => input(RIGHT, { attack: true }));
    expect(p.pos.x).toBeCloseTo(10.5 - 0.8 - 0.4);
    expect(Math.hypot(p.pos.x - 10.5, p.pos.z - 6)).toBeGreaterThanOrEqual(1.2 - 1e-6);
  });

  it('runs through step()', () => {
    const s = humanState();
    addEnemy(s, { x: 9.2, z: 6 });
    const events = step(s, input(RIGHT, { attack: true }), DT, content);
    expect(events).toContainEqual({ type: 'swing', step: 1 });
    expect(events.some((e) => e.type === 'hit')).toBe(true);
  });
});

describe('damageEnemy', () => {
  it('emits hit, and enemyDied when hp reaches 0', () => {
    const s = clearState();
    const e = addEnemy(s, { x: 3, z: 3 }, { hp: 20, maxHp: 20, kind: 'shooter' });
    expect(damageEnemy(s, e.id, 15, { x: 3, z: 3 })).toEqual([
      { type: 'hit', targetId: e.id, damage: 15, pos: { x: 3, z: 3 } },
    ]);
    expect(e.hp).toBe(5);
    const ev = damageEnemy(s, e.id, 15, { x: 3, z: 3 });
    expect(ev).toEqual([
      { type: 'hit', targetId: e.id, damage: 15, pos: { x: 3, z: 3 } },
      { type: 'enemyDied', id: e.id, kind: 'shooter', pos: { x: 3, z: 3 } },
    ]);
    expect(e.state).toBe('dead');
    expect(e.hp).toBe(0);
  });

  it('ignores dead, spawning and unknown enemies', () => {
    const s = clearState();
    const dead = addEnemy(s, { x: 3, z: 3 }, { state: 'dead', hp: 0 });
    const spawning = addEnemy(s, { x: 3, z: 3 }, { state: 'spawning' });
    expect(damageEnemy(s, dead.id, 10, dead.pos)).toEqual([]);
    expect(damageEnemy(s, spawning.id, 10, spawning.pos)).toEqual([]);
    expect(damageEnemy(s, 999, 10, { x: 0, z: 0 })).toEqual([]);
    expect(spawning.hp).toBe(1000);
  });

  it('a swing that kills reports enemyDied once', () => {
    const s = clearState();
    const e = addEnemy(s, { x: 9.2, z: 6 }, { hp: 15 });
    const ev = run(s, 30, () => input(RIGHT, { attack: true }));
    expect(ev.filter(({ e: x }) => x.type === 'enemyDied')).toHaveLength(1);
    expect(hits(ev)).toHaveLength(2);
    expect(e.state).toBe('dead');
  });
});

describe('phase step', () => {
  it('phase step moves 5u toward aim and damages enemies along path', () => {
    const s = clearState({ x: 3, z: 6 });
    const onPath = addEnemy(s, { x: 5, z: 6.5 });
    // within 0.8 of the path counting the enemy's radius: 1.1 - 0.4 = 0.7
    const nearPath = addEnemy(s, { x: 6, z: 7.1 });
    const offPath = addEnemy(s, { x: 6, z: 7.5 }); // 1.5 - 0.4 = 1.1
    const pastEnd = addEnemy(s, { x: 9.5, z: 6 }); // 1.5 past the end
    const behind = addEnemy(s, { x: 1.5, z: 6 });
    const ev = run(s, 1, () => input({ x: 12, z: 6 }, { phase: true }));
    expect(s.player.pos.x).toBeCloseTo(8);
    expect(s.player.pos.z).toBeCloseTo(6);
    expect(s.link.depth).toBe(DEEP);
    expect(ev.map(({ e }) => e)).toContainEqual({ type: 'phase', from: { x: 3, z: 6 }, to: { x: 8, z: 6 } });
    expect(onPath.hp).toBe(970);
    expect(nearPath.hp).toBe(970);
    for (const e of [offPath, pastEnd, behind]) expect(e.hp).toBe(1000);
    expect(hits(ev)).toHaveLength(2);
    expect(s.player.invuln).toBeCloseTo(0.25);
  });

  it('goes the full 5u even when the aim point is closer', () => {
    const s = clearState({ x: 3, z: 6 });
    run(s, 1, () => input({ x: 4, z: 6 }, { phase: true }));
    expect(s.player.pos.x).toBeCloseTo(8);
  });

  it('uses facing when aiming at the player', () => {
    const s = clearState({ x: 8, z: 3 });
    s.player.facing = { x: 0, z: 1 };
    run(s, 1, () => input({ x: 8, z: 3 }, { phase: true }));
    expect(s.player.pos.x).toBeCloseTo(8);
    expect(s.player.pos.z).toBeCloseTo(8);
  });

  it('phase step is refused below phaseMinTier (phaseDenied, no move, no cooldown, depth unchanged)', () => {
    const s = clearState({ x: 3, z: 6 });
    s.link.depth = 60;
    s.link.tier = 1;
    const ev = run(s, 30, () => input({ x: 12, z: 6 }, { phase: true }));
    expect(ev.map(({ e }) => e)).toEqual(Array(30).fill({ type: 'phaseDenied' }));
    expect(s.link.depth).toBe(60);
    expect(s.player.pos).toEqual({ x: 3, z: 6 });
    expect(s.player.phase.cooldown).toBe(0);
  });

  it('phase step at tier 1 emits one phaseDenied per press, no move, no cooldown', () => {
    const s = clearState({ x: 3, z: 6 });
    s.link.depth = 60;
    s.link.tier = 1;
    // three separate presses, with idle steps between them
    const presses = new Set([0, 10, 25]);
    const ev = run(s, 40, (i) => input({ x: 12, z: 6 }, { phase: presses.has(i) }));
    expect(ev).toEqual([...presses].map((frame) => ({ frame, e: { type: 'phaseDenied' } })));
    expect(s.player.pos).toEqual({ x: 3, z: 6 });
    expect(s.player.phase.cooldown).toBe(0);
    expect(s.player.invuln).toBe(0);
    expect(s.link.depth).toBe(60);
    // once deep enough, the very next press works: nothing was spent
    s.link.depth = DEEP;
    s.link.tier = 2;
    const ok = run(s, 1, () => input({ x: 12, z: 6 }, { phase: true }));
    expect(ok.map(({ e }) => e.type)).toEqual(['phase']);
  });

  it('phase step at tier 2 works and costs no depth', () => {
    const s = clearState({ x: 3, z: 6 });
    s.link.depth = 70;
    s.link.tier = 2;
    const ev = run(s, 1, () => input({ x: 12, z: 6 }, { phase: true }));
    expect(ev.map(({ e }) => e.type)).toEqual(['phase']);
    expect(s.player.pos.x).toBeCloseTo(8);
    expect(s.link.depth).toBe(70);
    expect(s.player.phase.cooldown).toBeCloseTo(2);
  });

  it('phase-step kill adds gain.phaseKill', () => {
    const g = content.link.gain;
    const s = clearState({ x: 3, z: 6 });
    s.encounter.status = 'fighting';
    addEnemy(s, { x: 5, z: 6 }, { hp: 10 }); // dies to the step
    addEnemy(s, { x: 7, z: 6 }); // survives it
    const before = s.link.depth;
    const ev = step(s, input({ x: 12, z: 6 }, { phase: true }), DT, content);
    const died = ev.filter((e) => e.type === 'enemyDied');
    expect(died).toHaveLength(1);
    expect(died[0]).toMatchObject({ phase: true });
    expect(s.link.depth).toBeCloseTo(before + 2 * g.hit + g.phaseKill);
    // an arc-cutter kill still gives the plain gain.kill
    const t = clearState();
    t.encounter.status = 'fighting';
    addEnemy(t, { x: 9.2, z: 6 }, { hp: 5 });
    addEnemy(t, { x: 12, z: 9 }); // keeps the fight going
    const tb = t.link.depth;
    const tev = step(t, input(RIGHT, { attack: true }), DT, content);
    expect(tev.find((e) => e.type === 'enemyDied')).not.toHaveProperty('phase');
    expect(t.link.depth).toBeCloseTo(tb + g.hit + g.kill);
  });

  it('phase step at phaseMinTier works and costs no depth', () => {
    const s = clearState({ x: 3, z: 6 });
    s.link.depth = 66;
    s.link.tier = 2;
    run(s, 1, () => input({ x: 12, z: 6 }, { phase: true }));
    expect(s.player.pos.x).toBeCloseTo(8);
    expect(s.link.depth).toBe(66);
  });

  it('2s cooldown: pressing again too soon does nothing, silently', () => {
    const s = clearState({ x: 2, z: 6 });
    run(s, 1, () => input({ x: 30, z: 6 }, { phase: true }));
    expect(s.player.pos.x).toBeCloseTo(7);
    const soon = run(s, 118, () => input({ x: 30, z: 6 }, { phase: true }));
    expect(soon).toEqual([]);
    expect(s.player.pos.x).toBeCloseTo(7);
    expect(s.link.depth).toBe(DEEP);
    const later = run(s, 2, () => input({ x: 30, z: 6 }, { phase: true }));
    expect(later.filter(({ e }) => e.type === 'phase')).toHaveLength(1);
    expect(s.player.pos.x).toBeCloseTo(12);
    expect(s.link.depth).toBe(DEEP);
  });

  it('phase step into a wall stops at the arena edge', () => {
    const s = clearState({ x: 13, z: 6 });
    run(s, 1, () => input({ x: 30, z: 6 }, { phase: true }));
    expect(s.player.pos.x).toBeCloseTo(16 - 0.4);
    const s2 = clearState({ x: 14, z: 10 });
    run(s2, 1, () => input({ x: 30, z: 30 }, { phase: true }));
    expect(s2.player.pos.x).toBeLessThanOrEqual(15.6 + 1e-9);
    expect(s2.player.pos.z).toBeLessThanOrEqual(11.6 + 1e-9);
  });

  it('phase step into pillar stops at the pillar edge', () => {
    const s = clearState({ x: 3, z: 6 });
    s.arena.pillars = [{ pos: { x: 8, z: 6 }, r: 0.8 }];
    run(s, 1, () => input({ x: 30, z: 6 }, { phase: true }));
    expect(s.player.pos.x).toBeCloseTo(8 - 0.8 - 0.4);
    expect(Math.hypot(s.player.pos.x - 8, s.player.pos.z - 6)).toBeGreaterThanOrEqual(1.2 - 1e-9);
  });

  it('phase step never tunnels through a pillar, and only damages up to where it stopped', () => {
    const s = clearState({ x: 3, z: 6 });
    s.arena.pillars = [{ pos: { x: 6, z: 6 }, r: 0.8 }];
    const beyond = addEnemy(s, { x: 7.5, z: 6 });
    run(s, 1, () => input({ x: 30, z: 6 }, { phase: true }));
    expect(s.player.pos.x).toBeCloseTo(6 - 1.2);
    expect(beyond.hp).toBe(1000);
  });

  it('a glancing phase past a pillar is not stopped', () => {
    const s = clearState({ x: 3, z: 6 });
    s.arena.pillars = [{ pos: { x: 6, z: 7.3 }, r: 0.8 }]; // 1.3 from the path, more than 0.8 + 0.4
    run(s, 1, () => input({ x: 30, z: 6 }, { phase: true }));
    expect(s.player.pos.x).toBeCloseTo(8);
  });

  it('from many starts and aims, never ends inside geometry or passes through a pillar', () => {
    let seed = 12345;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let n = 0; n < 500; n++) {
      const s = createState(content); // the real pillars
      s.link.depth = DEEP;
      s.link.tier = 2;
      s.player.pos = { x: 0.4 + rand() * 15.2, z: 0.4 + rand() * 11.2 };
      // start somewhere legal
      if (s.arena.pillars.some((p) => Math.hypot(s.player.pos.x - p.pos.x, s.player.pos.z - p.pos.z) < p.r + 0.4)) continue;
      const from = { ...s.player.pos };
      const ev = run(s, 1, () => input({ x: rand() * 16, z: rand() * 12 }, { phase: true }));
      const to = s.player.pos;
      if (ev.some(({ e }) => e.type === 'phaseDenied')) {
        // blocked: nothing moves and nothing is spent
        expect(to).toEqual(from);
        expect(s.link.depth).toBe(DEEP);
        continue;
      }
      expect(ev.some(({ e }) => e.type === 'phase')).toBe(true);
      expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeLessThanOrEqual(5 + 1e-6);
      expect(to.x).toBeGreaterThanOrEqual(0.4 - 1e-9);
      expect(to.x).toBeLessThanOrEqual(15.6 + 1e-9);
      expect(to.z).toBeGreaterThanOrEqual(0.4 - 1e-9);
      expect(to.z).toBeLessThanOrEqual(11.6 + 1e-9);
      for (let k = 0; k <= 50; k++) {
        const q = { x: from.x + ((to.x - from.x) * k) / 50, z: from.z + ((to.z - from.z) * k) / 50 };
        for (const p of s.arena.pillars) {
          expect(Math.hypot(q.x - p.pos.x, q.z - p.pos.z)).toBeGreaterThanOrEqual(p.r + 0.4 - 1e-6);
        }
      }
    }
  });

  const deg = (d: number) => (d * Math.PI) / 180;
  /** Aim point far along the angle `a` (radians, from +x toward +z) from `p`. */
  const aimAt = (p: Vec2, a: number): Vec2 => ({ x: p.x + Math.cos(a) * 20, z: p.z + Math.sin(a) * 20 });

  it('hugging a wall, aimed slightly into it: slides along the wall, costing no depth', () => {
    const s = clearState({ x: 3, z: 0.4 }); // touching the top wall (z = 0)
    const ev = run(s, 1, () => input(aimAt(s.player.pos, deg(-1)), { phase: true }));
    expect(ev.some(({ e }) => e.type === 'phase')).toBe(true);
    expect(s.player.pos.z).toBeCloseTo(0.4);
    expect(s.player.pos.x - 3).toBeGreaterThan(4.9);
    expect(s.link.depth).toBe(DEEP);
    expect(s.player.phase.cooldown).toBeGreaterThan(0);
  });

  it('touching a pillar, glancing aim: slides round the side, costing no depth', () => {
    const s = clearState({ x: 8, z: 4.8 }); // touching the pillar from -z
    s.arena.pillars = [{ pos: { x: 8, z: 6 }, r: 0.8 }];
    const from = { ...s.player.pos };
    const ev = run(s, 1, () => input(aimAt(from, deg(10)), { phase: true }));
    expect(ev.some(({ e }) => e.type === 'phase')).toBe(true);
    expect(Math.hypot(s.player.pos.x - from.x, s.player.pos.z - from.z)).toBeGreaterThan(4);
    expect(Math.hypot(s.player.pos.x - 8, s.player.pos.z - 6)).toBeGreaterThanOrEqual(1.2 - 1e-9);
    expect(s.link.depth).toBe(DEEP);
  });

  it('the path of a slid step damages enemies along it', () => {
    const s = clearState({ x: 3, z: 0.4 });
    const e = addEnemy(s, { x: 5, z: 0.6 });
    run(s, 1, () => input(aimAt(s.player.pos, deg(-5)), { phase: true }));
    expect(e.hp).toBe(970);
  });

  it('blocked dead-on (wall, corner, pillar): phaseDenied, link, cooldown and position unchanged', () => {
    const cases: { pos: Vec2; aim: number; pillar?: boolean }[] = [
      { pos: { x: 15.6, z: 6 }, aim: 0 }, // right wall, straight in
      { pos: { x: 15.6, z: 6 }, aim: deg(5) }, // nearly straight in: the slide is too short
      { pos: { x: 0.4, z: 0.4 }, aim: deg(-135) }, // into the corner
      { pos: { x: 6.8, z: 6 }, aim: 0, pillar: true }, // into the pillar's face
    ];
    for (const k of cases) {
      const s = clearState(k.pos);
      if (k.pillar) s.arena.pillars = [{ pos: { x: 8, z: 6 }, r: 0.8 }];
      const ev = run(s, 1, () => input(aimAt(k.pos, k.aim), { phase: true }));
      expect(ev.map(({ e }) => e)).toEqual([{ type: 'phaseDenied', blocked: true }]);
      expect(s.link.depth).toBe(DEEP);
      expect(s.player.phase.cooldown).toBe(0);
      expect(s.player.pos).toEqual(k.pos);
      expect(s.player.invuln).toBe(0);
    }
  });

  it('a step that travels at least minTravel before the wall is not denied', () => {
    const s = clearState({ x: 14.4, z: 6 }); // 1.2 from the wall's stop line
    const ev = run(s, 1, () => input({ x: 30, z: 6 }, { phase: true }));
    expect(ev.some(({ e }) => e.type === 'phase')).toBe(true);
    expect(s.player.pos.x).toBeCloseTo(15.6);
    expect(s.link.depth).toBe(DEEP);
  });

  it('runs through step() and grants 0.25s of invulnerability', () => {
    const s = clearState({ x: 3, z: 6 });
    const events = step(s, input({ x: 12, z: 6 }, { phase: true }), DT, content);
    expect(events.some((e) => e.type === 'phase')).toBe(true);
    expect(s.player.invuln).toBeGreaterThan(0.2);
    for (let i = 0; i < 15; i++) step(s, input({ x: 12, z: 6 }), DT, content);
    expect(s.player.invuln).toBe(0);
  });
});
