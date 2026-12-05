import { describe, it, expect } from 'vitest';
import { loadContent } from '../../src/content/index';
import { createState, step } from '../../src/rules/step';
import { updateEncounters, restart, pickSpawnPoints } from '../../src/rules/encounters';
import { damageEnemy } from '../../src/rules/weapons';
import { startPullAway } from '../../src/rules/link';
import type { EnemyKind, GameEvent, GameState, InputFrame } from '../../src/rules/types';

const content = loadContent();
const DT = 1 / 60;

const idle: InputFrame = { move: { x: 0, z: 0 }, aim: { x: 30, z: 6 }, attack: false, dash: false, phase: false };

function steps(s: GameState, seconds: number): GameEvent[] {
  const out: GameEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) out.push(...step(s, idle, DT, content));
  return out;
}

const types = (ev: GameEvent[]) => ev.map((e) => e.type);
const alive = (s: GameState) => s.enemies.filter((e) => e.state !== 'dead');
const kinds = (s: GameState) => alive(s).map((e) => e.kind).sort();

function killAll(s: GameState): void {
  for (const e of alive(s)) {
    e.state = 'chase'; // damageEnemy ignores spawning enemies
    damageEnemy(s, e.id, 10000, e.pos);
  }
}

/** Steps through the intro until the encounter starts; returns the events. */
function untilFighting(s: GameState): GameEvent[] {
  const out: GameEvent[] = [];
  for (let i = 0; i < 600 && s.encounter.status !== 'fighting'; i++) out.push(...step(s, idle, DT, content));
  return out;
}

const EXPECTED: EnemyKind[][] = [
  ['rusher', 'rusher', 'rusher'],
  ['rusher', 'rusher', 'shooter', 'shooter'],
  ['jammer', 'rusher', 'rusher', 'shooter'],
  ['jammer', 'jammer', 'rusher', 'rusher', 'shooter', 'shooter', 'shooter'],
  ['elite', 'rusher', 'rusher'],
];

describe('encounters content', () => {
  it('encounters.json lists the five encounters with a 2s intro', () => {
    expect(content.encounters.introDuration).toBe(2);
    const lists = content.encounters.list.map((enc) =>
      enc.enemies.flatMap((g) => Array<EnemyKind>(g.count).fill(g.kind)).sort(),
    );
    expect(lists).toEqual(EXPECTED);
  });

  it('every spawn point is inside the arena and clear of pillars', () => {
    const maxR = Math.max(...Object.values(content.enemies.kinds).map((k) => k.radius));
    for (const p of content.encounters.spawnPoints) {
      expect(p.x).toBeGreaterThanOrEqual(maxR);
      expect(p.x).toBeLessThanOrEqual(content.player.arena.w - maxR);
      expect(p.z).toBeGreaterThanOrEqual(maxR);
      expect(p.z).toBeLessThanOrEqual(content.player.arena.d - maxR);
      for (const pl of content.player.arena.pillars) {
        expect(Math.hypot(p.x - pl.pos.x, p.z - pl.pos.z)).toBeGreaterThanOrEqual(pl.r + maxR);
      }
    }
  });

  it('loadContent rejects an unknown enemy kind and a spawn point inside a pillar', () => {
    const raw = JSON.parse(JSON.stringify(content.encounters));
    raw.list[0].enemies[0].kind = 'dragon';
    expect(() => loadContent({ encounters: raw })).toThrow(/encounters\.json.*list\.0\.enemies\.0\.kind/);
    const raw2 = JSON.parse(JSON.stringify(content.encounters));
    raw2.spawnPoints[0] = { ...content.player.arena.pillars[0].pos };
    expect(() => loadContent({ encounters: raw2 })).toThrow(/encounters\.json.*spawnPoints\.0/);
  });

  it('pickSpawnPoints picks the points furthest from the player', () => {
    const s = createState(content);
    s.player.pos = { x: 2, z: 2 };
    const pts = pickSpawnPoints(s, 3, content);
    const all = content.encounters.spawnPoints.map((p) => Math.hypot(p.x - 2, p.z - 2)).sort((a, b) => b - a);
    expect(pts.map((p) => Math.hypot(p.x - 2, p.z - 2))).toEqual(all.slice(0, 3));
  });
});

describe('encounter sequence', () => {
  it('starts in a 2s intro, then spawns encounter 1 and emits encounterStart', () => {
    const s = createState(content);
    expect(s.encounter).toEqual({ index: 0, status: 'intro', t: 0 });
    let ev = steps(s, 1.9);
    expect(types(ev)).not.toContain('encounterStart');
    expect(s.enemies).toHaveLength(0);
    ev = steps(s, 0.15);
    expect(ev).toContainEqual({ type: 'encounterStart', index: 0 });
    expect(s.encounter.status).toBe('fighting');
    expect(kinds(s)).toEqual(EXPECTED[0]);
    expect(s.enemies.every((e) => e.state === 'spawning')).toBe(true);
    // spawned away from the player
    for (const e of s.enemies) expect(Math.hypot(e.pos.x - s.player.pos.x, e.pos.z - s.player.pos.z)).toBeGreaterThan(4);
  });

  it('encounter advances only when all enemies dead', () => {
    const s = createState(content);
    s.settings.godMode = true;
    untilFighting(s);
    const [a, b, c] = s.enemies;
    for (const e of [a, b]) {
      e.state = 'chase';
      damageEnemy(s, e.id, 1000, e.pos);
    }
    let ev = steps(s, 1);
    expect(types(ev)).not.toContain('encounterCleared');
    expect(s.encounter).toMatchObject({ index: 0, status: 'fighting' });

    c.state = 'chase';
    damageEnemy(s, c.id, 1000, c.pos);
    ev = steps(s, DT);
    expect(ev).toContainEqual({ type: 'encounterCleared', index: 0 });
    expect(s.encounter).toMatchObject({ index: 1, status: 'intro' });

    ev = untilFighting(s);
    expect(ev).toContainEqual({ type: 'encounterStart', index: 1 });
    expect(kinds(s)).toEqual(EXPECTED[1]);
  });

  it('victory after encounter 5', () => {
    const s = createState(content);
    s.settings.godMode = true;
    const all: GameEvent[] = [];
    for (let i = 0; i < 5; i++) {
      all.push(...untilFighting(s));
      expect(s.encounter.index).toBe(i);
      expect(kinds(s)).toEqual(EXPECTED[i]);
      expect(types(all)).not.toContain('victory');
      killAll(s);
      all.push(...steps(s, DT));
    }
    expect(all.filter((e) => e.type === 'encounterCleared')).toHaveLength(5);
    expect(all).toContainEqual({ type: 'victory' });
    expect(s.encounter.status).toBe('victory');

    // the fight stops: nothing spawns or happens any more
    const after = steps(s, 5);
    expect(after).toEqual([]);
    expect(s.encounter.status).toBe('victory');
    expect(s.enemies).toHaveLength(0);
  });

  it('defeat at hp 0, not in godMode', () => {
    const god = createState(content);
    god.settings.godMode = true;
    god.player.hp = 0;
    expect(types(steps(god, 0.5))).not.toContain('defeat');
    expect(god.encounter.status).toBe('intro');

    const s = createState(content);
    untilFighting(s);
    s.player.hp = 0;
    const ev = steps(s, DT);
    expect(ev).toContainEqual({ type: 'defeat' });
    expect(s.encounter.status).toBe('defeat');

    // nothing advances after defeat: enemies freeze, no damage, no more events
    s.player.hp = 50;
    const before = JSON.stringify(s.enemies);
    expect(steps(s, 3)).toEqual([]);
    expect(JSON.stringify(s.enemies)).toBe(before);
    expect(s.player.hp).toBe(50);
  });

  it('enemies can actually kill the player', () => {
    const s = createState(content);
    untilFighting(s);
    s.player.hp = 5;
    const ev = steps(s, 20);
    expect(types(ev)).toContain('defeat');
    expect(ev.filter((e) => e.type === 'defeat')).toHaveLength(1);
  });

  it('updateEncounters is a no-op once the run is over', () => {
    const s = createState(content);
    s.encounter = { index: 4, status: 'victory', t: 0 };
    expect(updateEncounters(s, DT, content)).toEqual([]);
    expect(s.enemies).toHaveLength(0);
  });

  it('restart resets hp, link, enemies, encounter 0', () => {
    const s = createState(content);
    s.settings = { penalty: 'fuzz', godMode: true };
    untilFighting(s);
    s.settings.godMode = false;
    s.player.hp = 0;
    s.player.pos = { x: 1, z: 1 };
    s.player.dash.cooldown = 0.5;
    s.player.phase.cooldown = 0.7;
    s.link.value = 3;
    s.link.low = true;
    startPullAway(s, 10);
    s.projectiles.push({ id: 999, pos: { x: 1, z: 1 }, vel: { x: 1, z: 0 }, damage: 8, life: 1, radius: 0.15 });
    steps(s, DT);
    expect(s.encounter.status).toBe('defeat');

    restart(s, content);
    const fresh = createState(content);
    expect(s.player).toEqual(fresh.player);
    expect(s.link).toEqual(fresh.link);
    expect(s.enemies).toEqual([]);
    expect(s.projectiles).toEqual([]);
    expect(s.encounter).toEqual({ index: 0, status: 'intro', t: 0 });
    expect(s.settings).toEqual({ penalty: 'fuzz', godMode: false });

    // and the fight runs again
    const ev = untilFighting(s);
    expect(ev).toContainEqual({ type: 'encounterStart', index: 0 });
  });
});
