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

/**
 * Kills group after group until the current encounter is over (each kill-all
 * brings in the next reinforcement group, if there is one); returns the events.
 */
function clearEncounter(s: GameState, c = content): GameEvent[] {
  const out: GameEvent[] = [];
  const index = s.encounter.index;
  for (let i = 0; i < 50 && s.encounter.status === 'fighting' && s.encounter.index === index; i++) {
    killAll(s);
    out.push(...step(s, idle, DT, c));
  }
  return out;
}

/** The opening group of each encounter (reinforcements come on top). */
const EXPECTED: EnemyKind[][] = [
  ['rusher', 'rusher', 'rusher'],
  ['rusher', 'rusher', 'shooter'],
  ['jammer', 'rusher', 'rusher'],
  ['jammer', 'rusher', 'rusher', 'rusher', 'shooter', 'shooter', 'shooter'],
  ['elite', 'rusher', 'rusher'],
];

/** One small encounter with two reinforcement groups, then a second encounter, for the wave rules. */
function waveContent(extra: Record<string, unknown> = {}) {
  const raw = JSON.parse(JSON.stringify(content.encounters));
  raw.reinforceWhenLeft = 1;
  raw.healOnClear = 30;
  raw.list = [
    {
      enemies: [{ kind: 'rusher', count: 3 }],
      reinforcements: [{ enemies: [{ kind: 'shooter', count: 2 }] }, { enemies: [{ kind: 'jammer', count: 1 }] }],
    },
    { enemies: [{ kind: 'rusher', count: 1 }] },
  ];
  return loadContent({ encounters: { ...raw, ...extra } });
}

describe('encounters content', () => {
  it('encounters.json lists the five encounters with a 2s intro', () => {
    expect(content.encounters.introDuration).toBe(2);
    const lists = content.encounters.list.map((enc) =>
      enc.enemies.flatMap((g) => Array<EnemyKind>(g.count).fill(g.kind)).sort(),
    );
    expect(lists).toEqual(EXPECTED);
    // every encounter brings reinforcements, and no jammer appears before encounter 3
    for (const enc of content.encounters.list) expect(enc.reinforcements?.length).toBeGreaterThan(0);
    const all = (i: number) =>
      [content.encounters.list[i], ...(content.encounters.list[i].reinforcements ?? [])].flatMap((g) => g.enemies.map((e) => e.kind));
    expect(all(0)).not.toContain('jammer');
    expect(all(1)).not.toContain('jammer');
    expect(all(2)).toContain('jammer');
    expect(content.encounters.reinforceWhenLeft).toBe(1);
    expect(content.encounters.healOnClear).toBe(30);
  });

  it('loadContent checks reinforcement groups, reinforceWhenLeft and healOnClear', () => {
    const raw = JSON.parse(JSON.stringify(content.encounters));
    raw.list[0].reinforcements[0].enemies[0].kind = 'dragon';
    expect(() => loadContent({ encounters: raw })).toThrow(/encounters\.json.*list\.0\.reinforcements\.0\.enemies\.0\.kind/);
    const big = JSON.parse(JSON.stringify(content.encounters));
    big.list[0].reinforcements[0].enemies[0].count = 99;
    expect(() => loadContent({ encounters: big })).toThrow(/encounters\.json.*list\.0\.reinforcements\.0\.enemies.*spawnPoints/);
    expect(() => loadContent({ encounters: { ...content.encounters, healOnClear: -1 } })).toThrow(/encounters\.json.*healOnClear/);
    expect(() => loadContent({ encounters: { ...content.encounters, reinforceWhenLeft: 1.5 } })).toThrow(/encounters\.json.*reinforceWhenLeft/);
    // an encounter without reinforcements is still fine
    const plain = JSON.parse(JSON.stringify(content.encounters));
    delete plain.list[0].reinforcements;
    expect(loadContent({ encounters: plain }).encounters.list[0].reinforcements).toBeUndefined();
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
    expect(alive(s)).toContain(c);

    ev = clearEncounter(s);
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
      all.push(...clearEncounter(s));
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

  it('reinforcements arrive when at most reinforceWhenLeft enemies are alive; the encounter clears after the last group', () => {
    const c = waveContent();
    const s = createState(c);
    s.settings.godMode = true;
    const run = (seconds: number) => {
      const out: GameEvent[] = [];
      for (let i = 0; i < Math.round(seconds / DT); i++) out.push(...step(s, idle, DT, c));
      return out;
    };
    const kill = (n: number) => {
      for (const e of alive(s).slice(0, n)) {
        e.state = 'chase';
        damageEnemy(s, e.id, 10000, e.pos);
      }
    };
    while (s.encounter.status !== 'fighting') run(DT);
    expect(kinds(s)).toEqual(['rusher', 'rusher', 'rusher']);

    // 2 of 3 left: nothing new
    kill(1);
    let ev = run(0.5);
    expect(kinds(s)).toEqual(['rusher', 'rusher']);

    // 1 left: the first reinforcement group appears (spawning, away from the player), with no event
    kill(1);
    ev = run(DT);
    expect(kinds(s)).toEqual(['rusher', 'shooter', 'shooter']);
    expect(s.enemies.filter((e) => e.kind === 'shooter').every((e) => e.state === 'spawning')).toBe(true);
    expect(types(ev)).not.toContain('encounterStart');
    expect(s.encounter.reinforced).toBe(1);
    // only one group at a time
    ev = run(0.5);
    expect(kinds(s)).toEqual(['rusher', 'shooter', 'shooter']);

    // all dead, but a group is still to come: not cleared, the last group arrives instead
    kill(3);
    ev = run(DT);
    expect(types(ev)).not.toContain('encounterCleared');
    expect(kinds(s)).toEqual(['jammer']);
    expect(s.encounter).toMatchObject({ index: 0, status: 'fighting', reinforced: 2 });

    // last group dead: cleared, heal applied, the next encounter starts fresh
    s.player.hp = 50;
    kill(1);
    ev = run(DT);
    expect(ev).toContainEqual({ type: 'encounterCleared', index: 0 });
    expect(s.player.hp).toBe(80);
    expect(s.encounter).toEqual({ index: 1, status: 'intro', t: 0 });
    while (s.encounter.status !== 'fighting') run(DT);
    expect(kinds(s)).toEqual(['rusher']);
    expect(s.encounter.reinforced).toBeUndefined();
  });

  it('healOnClear never heals past the maximum, and a dead player is not revived by it', () => {
    const c = waveContent({ list: [{ enemies: [{ kind: 'rusher', count: 1 }] }, { enemies: [{ kind: 'rusher', count: 1 }] }] });
    const s = createState(c);
    while (s.encounter.status !== 'fighting') step(s, idle, DT, c);
    s.player.hp = 90;
    killAll(s);
    step(s, idle, DT, c);
    expect(s.player.hp).toBe(100);

    const d = createState(c);
    while (d.encounter.status !== 'fighting') step(d, idle, DT, c);
    d.player.hp = 0;
    killAll(d);
    const ev = step(d, idle, DT, c);
    expect(ev).toContainEqual({ type: 'defeat' });
    expect(d.player.hp).toBe(0);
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

  it('restart resets hp, link (depth 20, tier 0, no pull-away), enemies, encounter 0', () => {
    const s = createState(content);
    s.settings = { godMode: true };
    untilFighting(s);
    s.settings.godMode = false;
    s.player.hp = 0;
    s.player.pos = { x: 1, z: 1 };
    s.player.dash.cooldown = 0.5;
    s.player.phase.cooldown = 0.7;
    s.link.depth = 95;
    s.link.tier = 3;
    startPullAway(s, 10);
    s.projectiles.push({ id: 999, pos: { x: 1, z: 1 }, vel: { x: 1, z: 0 }, damage: 8, life: 1, radius: 0.15 });
    steps(s, DT);
    expect(s.encounter.status).toBe('defeat');

    restart(s, content);
    const fresh = createState(content);
    expect(s.player).toEqual(fresh.player);
    expect(s.link).toEqual(fresh.link);
    expect(s.link).toEqual({ depth: 20, tier: 0, pullAway: 0 });
    expect(s.enemies).toEqual([]);
    expect(s.projectiles).toEqual([]);
    expect(s.encounter).toEqual({ index: 0, status: 'intro', t: 0 });
    expect(s.settings).toEqual({ godMode: false });

    // and the fight runs again
    const ev = untilFighting(s);
    expect(ev).toContainEqual({ type: 'encounterStart', index: 0 });
  });
});
