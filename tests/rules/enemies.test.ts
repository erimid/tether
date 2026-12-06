import { describe, it, expect } from 'vitest';
import { loadContent } from '../../src/content/index';
import { fixedNumbers } from './fixedNumbers';
import { createState, step } from '../../src/rules/step';
import { updateEnemies, updateProjectiles, spawnEnemy, steerAroundPillars } from '../../src/rules/enemies';
import { updateWeapons } from '../../src/rules/weapons';
import type { Enemy, EnemyKind, GameEvent, GameState, InputFrame, Vec2 } from '../../src/rules/types';

const shipped = loadContent();
const content = fixedNumbers(loadContent());
const DT = 1 / 60;
const EPS = 1e-6;

function input(aim: Vec2 = { x: 30, z: 6 }, extra: Partial<InputFrame> = {}): InputFrame {
  return { move: { x: 0, z: 0 }, aim, attack: false, dash: false, phase: false, ...extra };
}

/** A mid-fight state with no pillars and no encounter spawning, the player at `pos`. */
function fightState(pos: Vec2 = { x: 8, z: 6 }): GameState {
  const s = createState(content);
  s.arena.pillars = [];
  s.player.pos = { ...pos };
  s.encounter = { index: 0, status: 'fighting', t: 0 };
  return s;
}

/** Adds a ready (already spawned) enemy of `kind` at `pos`. */
function add(s: GameState, kind: EnemyKind, pos: Vec2): Enemy {
  const e = spawnEnemy(s, kind, pos, content);
  e.state = 'chase';
  e.t = 0;
  return e;
}

/** Runs updateEnemies + updateProjectiles; events are tagged with the time they happened. */
function run(s: GameState, seconds: number, each?: (s: GameState) => void): { t: number; e: GameEvent }[] {
  const out: { t: number; e: GameEvent }[] = [];
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    s.time += DT;
    each?.(s);
    for (const e of updateEnemies(s, DT, content)) out.push({ t: s.time, e });
    for (const e of updateProjectiles(s, DT, content)) out.push({ t: s.time, e });
  }
  return out;
}

const ofType = <T extends GameEvent['type']>(ev: { t: number; e: GameEvent }[], type: T) =>
  ev.filter((x) => x.e.type === type) as { t: number; e: Extract<GameEvent, { type: T }> }[];
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);

describe('enemies content', () => {
  it('enemies.json has the starting values', () => {
    const k = shipped.enemies.kinds;
    expect(shipped.enemies.spawnDuration).toBe(0.8);
    expect(k.rusher).toMatchObject({ hp: 30, speed: 4.5, knockbackTaken: 1 });
    expect(k.rusher.lunge).toMatchObject({ triggerRange: 2.2, windup: 0.5, distance: 3, damage: 8, recover: 0.6 });
    expect(k.shooter).toMatchObject({ hp: 25, speed: 3, keepAway: { min: 5, max: 7 } });
    expect(k.shooter.bolt).toMatchObject({ windup: 0.6, speed: 9, damage: 5, cooldown: 2.2 });
    expect(k.jammer).toMatchObject({ hp: 30, speed: 2, keepAway: { min: 4, max: 6 }, jam: { radius: 6.5 } });
    // the jammer reaches further than it stands off, so it jams unless the player backs right away or kills it
    expect(k.jammer.jam!.radius).toBeGreaterThan(k.jammer.keepAway!.max);
    expect(k.jammer.lunge).toBeUndefined();
    expect(k.jammer.bolt).toBeUndefined();
    expect(k.elite).toMatchObject({ hp: 340, speed: 3.5, knockbackTaken: 0.3, jam: { radius: 3.5 } });
    expect(k.elite.lunge).toMatchObject({ windup: 0.6, damage: 24 });
  });

  it('loadContent names enemies.json and the missing field', () => {
    const raw = JSON.parse(JSON.stringify(rawEnemies()));
    delete raw.kinds.shooter.bolt.speed;
    expect(() => loadContent({ enemies: raw })).toThrow(/enemies\.json.*kinds\.shooter\.bolt\.speed/);
  });

  it('loadContent rejects a keepAway band with min above max', () => {
    const raw = JSON.parse(JSON.stringify(rawEnemies()));
    raw.kinds.jammer.keepAway = { min: 7, max: 4 };
    expect(() => loadContent({ enemies: raw })).toThrow(/enemies\.json.*keepAway/);
  });
});

/** The validated content as plain JSON, a stand-in for the raw file. */
function rawEnemies(): unknown {
  return JSON.parse(JSON.stringify(content.enemies));
}

describe('spawning', () => {
  it('spawnEnemy uses kind stats, a fresh id and a 0.8s spawning state', () => {
    const s = fightState();
    const id = s.nextId;
    const e = spawnEnemy(s, 'elite', { x: 2, z: 2 }, content);
    expect(e).toMatchObject({ id, kind: 'elite', hp: 300, maxHp: 300, state: 'spawning' });
    expect(e.t).toBeCloseTo(0.8);
    expect(s.nextId).toBe(id + 1);
    expect(s.enemies).toContain(e);
  });

  it('a spawning enemy does not move, attack, jam or collide, then becomes active after 0.8s', () => {
    const s = fightState();
    s.arena.pillars = [{ pos: { x: 4, z: 6 }, r: 0.8 }];
    const inPillar = spawnEnemy(s, 'rusher', { x: 4.2, z: 6 }, content); // overlapping a pillar
    const jam = spawnEnemy(s, 'jammer', { x: 9, z: 6 }, content); // player inside its aura
    const ev = run(s, 0.75);
    expect(inPillar.pos).toEqual({ x: 4.2, z: 6 });
    expect(jam.pos).toEqual({ x: 9, z: 6 });
    expect(s.link.depth).toBe(content.link.baseline);
    expect(ofType(ev, 'telegraph')).toHaveLength(0);
    run(s, 0.1);
    expect(inPillar.state).not.toBe('spawning');
    expect(dist(inPillar.pos, { x: 4, z: 6 })).toBeGreaterThanOrEqual(0.8 + inPillar.radius - EPS);
  });

  it('dead enemies are removed from the list', () => {
    const s = fightState();
    const e = add(s, 'rusher', { x: 2, z: 2 });
    e.state = 'dead';
    run(s, DT);
    expect(s.enemies).toHaveLength(0);
  });
});

describe('rusher', () => {
  it('rusher telegraphs before damaging', () => {
    const s = fightState({ x: 8, z: 6 });
    const r = add(s, 'rusher', { x: 12, z: 6 });
    const ev = run(s, 3);
    const tele = ofType(ev, 'telegraph');
    const hurt = ofType(ev, 'playerHurt');
    expect(hurt.length).toBeGreaterThan(0);
    expect(tele.length).toBeGreaterThan(0);
    expect(tele[0].e).toEqual({ type: 'telegraph', id: r.id, kind: 'rusher', duration: 0.5 });
    expect(tele[0].t).toBeLessThan(hurt[0].t);
    expect(hurt[0].t - tele[0].t).toBeGreaterThanOrEqual(0.5 - EPS);
    expect(hurt[0].e.damage).toBe(8);
  });

  it('winds up only within 2.2u and stands still during the windup', () => {
    const s = fightState({ x: 8, z: 6 });
    const r = add(s, 'rusher', { x: 13, z: 6 });
    let at: Vec2 | null = null;
    const ev = run(s, 2, () => {
      if (!at && r.state === 'windup') at = { ...r.pos };
    });
    const tele = ofType(ev, 'telegraph');
    expect(tele.length).toBeGreaterThan(0);
    expect(at).not.toBeNull();
    expect(dist(at!, s.player.pos)).toBeLessThanOrEqual(2.2 + EPS);
    expect(dist(at!, s.player.pos)).toBeGreaterThan(2.2 - 4.5 * DT - EPS);
  });

  it('deals contact damage at most once per attack', () => {
    const s = fightState({ x: 8, z: 6 });
    s.player.hp = 1000;
    s.player.maxHp = 1000;
    const r = add(s, 'rusher', { x: 10, z: 6 });
    // count hurts per attack (an attack runs from windup start to the next windup start)
    const perAttack: number[] = [];
    for (let i = 0; i < Math.round(6 / DT); i++) {
      s.time += DT;
      for (const e of updateEnemies(s, DT, content)) {
        if (e.type === 'telegraph') perAttack.push(0);
        if (e.type === 'playerHurt') perAttack[perAttack.length - 1]++;
      }
    }
    expect(r.state).not.toBe('dead');
    expect(perAttack.length).toBeGreaterThan(2);
    for (const n of perAttack.slice(0, -1)) expect(n).toBe(1);
  });

  it('player invulnerability blocks the lunge', () => {
    const s = fightState({ x: 8, z: 6 });
    add(s, 'rusher', { x: 10, z: 6 });
    const ev = run(s, 1, (st) => {
      st.player.invuln = 1;
    });
    expect(ofType(ev, 'playerHurt')).toHaveLength(0);
    expect(s.player.hp).toBe(100);
  });

  it('the lunge cannot pass through a pillar', () => {
    const s = fightState({ x: 8, z: 6 });
    s.arena.pillars = [{ pos: { x: 9, z: 6 }, r: 0.5 }];
    const r = add(s, 'rusher', { x: 10.1, z: 6 });
    run(s, 1.2);
    expect(r.pos.x).toBeGreaterThanOrEqual(9 + 0.5 + r.radius - EPS);
    expect(s.player.hp).toBe(100);
  });

  it('enemies do not stack on top of each other', () => {
    const s = fightState({ x: 8, z: 6 });
    const a = add(s, 'jammer', { x: 2, z: 6 });
    const b = add(s, 'jammer', { x: 2.05, z: 6 });
    run(s, 0.5);
    expect(dist(a.pos, b.pos)).toBeGreaterThanOrEqual(a.radius + b.radius - 0.05);
  });
});

describe('shooter', () => {
  it('shooter keeps distance band', () => {
    for (const start of [{ x: 10, z: 6 }, { x: 15, z: 6 }]) {
      const s = fightState({ x: 8, z: 6 });
      if (start.x === 15) s.player.pos = { x: 3, z: 6 };
      const sh = add(s, 'shooter', start);
      run(s, 4, (st) => {
        st.player.invuln = 10; // bolts don't matter here
      });
      const d: number[] = [];
      run(s, 3, (st) => {
        st.player.invuln = 10;
        d.push(dist(sh.pos, st.player.pos));
      });
      expect(Math.min(...d)).toBeGreaterThanOrEqual(5 - 0.1);
      expect(Math.max(...d)).toBeLessThanOrEqual(7 + 0.1);
    }
  });

  it('telegraphs 0.6s, fires a 9u/s bolt for 5 damage, then waits 2.2s', () => {
    const s = fightState({ x: 8, z: 6 });
    const sh = add(s, 'shooter', { x: 14, z: 6 });
    const ev = run(s, 4);
    const tele = ofType(ev, 'telegraph');
    const shots = ofType(ev, 'shot');
    expect(tele[0].e).toEqual({ type: 'telegraph', id: sh.id, kind: 'shooter', duration: 0.6 });
    expect(shots[0].e.id).toBe(sh.id);
    expect(shots[0].t - tele[0].t).toBeCloseTo(0.6, 1);
    expect(shots[1].t - shots[0].t).toBeGreaterThanOrEqual(2.2 + 0.6 - EPS);
    const hurt = ofType(ev, 'playerHurt');
    expect(hurt[0].e.damage).toBe(5);
    expect(hurt[0].t).toBeGreaterThan(shots[0].t);
  });

  it('a bolt flies at 9u/s and is removed when it hits the player', () => {
    const s = fightState({ x: 8, z: 6 });
    const sh = add(s, 'shooter', { x: 14, z: 6 });
    let bolt: Vec2 | null = null;
    const ev = run(s, 3, (st) => {
      if (!bolt && st.projectiles.length) bolt = { ...st.projectiles[0].vel };
    });
    expect(bolt).not.toBeNull();
    expect(Math.hypot(bolt!.x, bolt!.z)).toBeCloseTo(9);
    expect(bolt!.x).toBeLessThan(0); // toward the player
    expect(s.player.hp).toBe(100 - 5 * ofType(ev, 'playerHurt').length);
    expect(sh.state).not.toBe('dead');
  });

  it('a bolt passes an invulnerable player, and is removed by a pillar or wall', () => {
    const s = fightState({ x: 8, z: 6 });
    s.player.invuln = 10;
    s.projectiles.push({ id: s.nextId++, pos: { x: 10, z: 6 }, vel: { x: -9, z: 0 }, damage: 8, life: 5, radius: 0.15 });
    let ev = run(s, 0.4);
    expect(ofType(ev, 'playerHurt')).toHaveLength(0);
    expect(s.projectiles).toHaveLength(1);
    ev = run(s, 1);
    expect(s.projectiles).toHaveLength(0); // hit the x=0 wall

    const s2 = fightState({ x: 2, z: 6 });
    s2.arena.pillars = [{ pos: { x: 6, z: 6 }, r: 0.8 }];
    s2.projectiles.push({ id: s2.nextId++, pos: { x: 10, z: 6 }, vel: { x: -9, z: 0 }, damage: 8, life: 5, radius: 0.15 });
    ev = run(s2, 1);
    expect(s2.projectiles).toHaveLength(0);
    expect(ofType(ev, 'playerHurt')).toHaveLength(0);
  });

  it('a bolt expires when its life runs out', () => {
    const s = fightState({ x: 8, z: 1 });
    s.projectiles.push({ id: s.nextId++, pos: { x: 2, z: 6 }, vel: { x: 0.1, z: 0 }, damage: 8, life: 0.2, radius: 0.15 });
    run(s, 0.25);
    expect(s.projectiles).toHaveLength(0);
  });
});

describe('jammer and elite', () => {
  it('jammer pulls depth down (loss.jammerPerSec, 10/s) only inside radius 6.5', () => {
    const s = fightState({ x: 8, z: 6 });
    const j = add(s, 'jammer', { x: 8 + 6.4, z: 6 });
    updateEnemies(s, DT, content);
    expect(s.link.depth).toBeCloseTo(20 - 10 * DT);

    const s2 = fightState({ x: 8, z: 6 });
    add(s2, 'jammer', { x: 8 + 6.7, z: 6 });
    updateEnemies(s2, DT, content);
    expect(s2.link.depth).toBe(20);
    expect(j.state).toBe('chase');
  });

  it('jammer keeps 4-6u away and never attacks', () => {
    const s = fightState({ x: 8, z: 6 });
    const j = add(s, 'jammer', { x: 9, z: 6 });
    const ev = run(s, 5);
    expect(ofType(ev, 'telegraph')).toHaveLength(0);
    expect(ofType(ev, 'playerHurt')).toHaveLength(0);
    expect(dist(j.pos, s.player.pos)).toBeGreaterThanOrEqual(4 - 0.05);
    expect(dist(j.pos, s.player.pos)).toBeLessThanOrEqual(6 + 0.05);
  });

  it('elite jams within radius 3.5 at 10/s and lunges after a 0.6s telegraph for 20', () => {
    const s = fightState({ x: 8, z: 6 });
    const el = add(s, 'elite', { x: 10.5, z: 6 });
    updateEnemies(s, DT, content);
    expect(s.link.depth).toBeCloseTo(20 - 10 * DT);

    const s2 = fightState({ x: 8, z: 6 });
    const el2 = add(s2, 'elite', { x: 8 + 3.8, z: 6 });
    el2.state = 'recover';
    el2.t = 10; // keep it still
    updateEnemies(s2, DT, content);
    expect(s2.link.depth).toBe(20);

    const ev = run(s, 3);
    const tele = ofType(ev, 'telegraph');
    const hurt = ofType(ev, 'playerHurt');
    expect(tele[0].e).toEqual({ type: 'telegraph', id: el.id, kind: 'elite', duration: 0.6 });
    expect(hurt[0].e.damage).toBe(20);
    expect(hurt[0].t - tele[0].t).toBeGreaterThanOrEqual(0.6 - EPS);
  });

  it('the elite takes 30% of the finisher knockback', () => {
    const s = fightState({ x: 8, z: 6 });
    const el = add(s, 'elite', { x: 9.4, z: 6 });
    el.hp = el.maxHp = 1000;
    for (let i = 0; i < 17; i++) updateWeapons(s, input({ x: 30, z: 6 }, { attack: true }), DT, content);
    expect(el.pos.x).toBeCloseTo(9.4 + 1.5 * 0.3);
  });
});

describe('walking around pillars', () => {
  const pillar = { pos: { x: 8, z: 6 }, r: 0.8 };

  it('steerAroundPillars leaves a clear line alone and turns a blocked one into a tangent past the pillar', () => {
    const s = fightState({ x: 12, z: 6 });
    s.arena.pillars = [pillar];
    const east = { x: 1, z: 0 };
    // clear: well to the side, behind us, or beyond the target
    expect(steerAroundPillars(s, { x: 4, z: 9 }, east, 8, 0.4)).toEqual(east);
    expect(steerAroundPillars(s, { x: 10, z: 6 }, east, 2, 0.4)).toEqual(east);
    expect(steerAroundPillars(s, { x: 2, z: 6 }, east, 2, 0.4)).toEqual(east);
    // blocked, slightly above the centre line (smaller z): pass on that side
    const d = steerAroundPillars(s, { x: 4, z: 5.8 }, east, 8, 0.4);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(1);
    expect(d.x).toBeGreaterThan(0);
    expect(d.z).toBeLessThan(0);
    // the new line clears the pillar by at least the walker's radius
    const m = { x: pillar.pos.x - 4, z: pillar.pos.z - 5.8 };
    expect(Math.abs(d.x * m.z - d.z * m.x)).toBeGreaterThanOrEqual(0.8 + 0.4 - EPS);
    // and the mirror case passes on the other side
    expect(steerAroundPillars(s, { x: 4, z: 6.2 }, east, 8, 0.4).z).toBeGreaterThan(0);
  });

  it('a rusher exactly behind a pillar walks around it and reaches the player', () => {
    const s = fightState({ x: 12, z: 6 });
    s.arena.pillars = [pillar];
    s.player.invuln = 100;
    const r = add(s, 'rusher', { x: 3, z: 6 }); // dead in line: pillar centre between it and the player
    const ev = run(s, 4, (st) => {
      st.player.invuln = 100;
      expect(dist(r.pos, pillar.pos)).toBeGreaterThanOrEqual(pillar.r + r.radius - EPS);
    });
    expect(ofType(ev, 'telegraph').length).toBeGreaterThan(0);
    expect(r.pos.x).toBeGreaterThan(pillar.pos.x);
  });

  it('a shooter beyond its range behind a pillar comes around into range; a retreating jammer backs around one', () => {
    const s = fightState({ x: 14, z: 6 });
    s.arena.pillars = [pillar];
    const sh = add(s, 'shooter', { x: 2, z: 6 });
    run(s, 4, (st) => {
      st.player.invuln = 100;
    });
    expect(dist(sh.pos, s.player.pos)).toBeLessThanOrEqual(7 + 0.1);

    const s2 = fightState({ x: 4.6, z: 6 });
    s2.arena.pillars = [pillar];
    const j = add(s2, 'jammer', { x: 6.5, z: 6 }); // wants 4u of distance; the pillar is right behind it
    run(s2, 4);
    expect(dist(j.pos, s2.player.pos)).toBeGreaterThanOrEqual(4 - 0.05);
  });

  it('a lunge is still stopped by a pillar (pillars stay good cover)', () => {
    const s = fightState({ x: 10, z: 6 });
    s.arena.pillars = [pillar];
    const r = add(s, 'rusher', { x: 6.6, z: 6 });
    r.state = 'windup';
    r.t = DT;
    r.aimDir = { x: 1, z: 0 };
    const ev = run(s, 1);
    expect(ofType(ev, 'playerHurt')).toHaveLength(0);
    expect(r.pos.x).toBeLessThan(pillar.pos.x);
  });
});

describe('through step()', () => {
  it('enemies and projectiles run in step()', () => {
    const s = fightState({ x: 8, z: 6 });
    add(s, 'rusher', { x: 10, z: 6 });
    const ev: GameEvent[] = [];
    for (let i = 0; i < 120; i++) ev.push(...step(s, input(), DT, content));
    expect(ev.some((e) => e.type === 'telegraph')).toBe(true);
    expect(ev.some((e) => e.type === 'playerHurt')).toBe(true);
  });
});
