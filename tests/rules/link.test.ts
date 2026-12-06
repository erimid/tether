import { describe, it, expect } from 'vitest';
import { loadContent } from '../../src/content/index';
import { fixedNumbers } from './fixedNumbers';
import { createState, restart, step } from '../../src/rules/step';
import { addDepth, depthFromEvents, jamAt, startPullAway, tierMods, tierOf, updateLink } from '../../src/rules/link';
import { hurtPlayer } from '../../src/rules/movement';
import { spawnEnemy, updateEnemies } from '../../src/rules/enemies';
import { advance, MAX_FRAME, STEP } from '../../src/loop';
import type { GameEvent, GameState, InputFrame } from '../../src/rules/types';

const shipped = loadContent();
const content = fixedNumbers(loadContent());
const DT = 1 / 60;
const idle: InputFrame = { move: { x: 0, z: 0 }, aim: { x: 9, z: 6 }, attack: false, dash: false, phase: false };

/** A fresh state in the middle of a fight (no passive settling), depth set to `depth` if given. */
function fighting(depth?: number): GameState {
  const s = createState(content);
  s.encounter.status = 'fighting';
  if (depth !== undefined) addDepth(s, depth - s.link.depth, content);
  return s;
}

/** Runs updateLink for `seconds` and returns every event, advancing s.time like step() does. */
function run(s: GameState, seconds: number, each?: (s: GameState) => GameEvent[] | void): GameEvent[] {
  const events: GameEvent[] = [];
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    s.time += DT;
    events.push(...(each?.(s) ?? []));
    events.push(...updateLink(s, DT, content));
  }
  return events;
}

const tierEvents = (events: GameEvent[]) => events.filter((e) => e.type === 'tierUp' || e.type === 'tierDown');
const count = (events: GameEvent[], type: GameEvent['type']) => events.filter((e) => e.type === type).length;

describe('link content', () => {
  it('link.json has the starting values', () => {
    expect(shipped.link).toEqual({
      max: 100,
      baseline: 20,
      tiers: [30, 60, 90],
      gain: { hit: 2, finisher: 4, kill: 5, phaseKill: 6, closeDodge: 10 },
      loss: { perDamage: 5, jammerPerSec: 12 },
      settleTowardBaselinePerSec: 32,
      pullAway: { duration: 10, sinkPerSec: 4, cap: 50 },
      tierMods: [
        { moveSpeed: 1.0, attackSpeed: 1.0, damageTaken: 1.0, regenPerSec: 0, finisherDamage: 1.0 },
        { moveSpeed: 1.12, attackSpeed: 1.12, damageTaken: 0.85, regenPerSec: 0, finisherDamage: 1.0 },
        { moveSpeed: 1.2, attackSpeed: 1.2, damageTaken: 0.75, regenPerSec: 2, finisherDamage: 1.3 },
        { moveSpeed: 1.25, attackSpeed: 1.25, damageTaken: 0.7, regenPerSec: 3, finisherDamage: 1.4 },
      ],
      tierNames: ['', 'Synced', 'Deep', 'Resonant'],
      phaseMinTier: 2,
      closeDodgeWindow: 0.15,
      relic: { guardCooldown: [8, 5], counterCooldown: [5, 3], counterDamage: 20, counterRange: 2.2 },
    });
  });

  it('loadContent names link.json and the missing field', () => {
    const link = JSON.parse(JSON.stringify(content.link)) as { pullAway: Record<string, unknown> };
    delete link.pullAway.sinkPerSec;
    expect(() => loadContent({ link })).toThrow(/link\.json.*pullAway\.sinkPerSec/);
    const link2 = JSON.parse(JSON.stringify(content.link)) as { tierMods: Record<string, unknown>[] };
    delete link2.tierMods[2].regenPerSec;
    expect(() => loadContent({ link: link2 })).toThrow(/link\.json.*tierMods\.2\.regenPerSec/);
  });

  it('loadContent rejects thresholds that are not rising, too many tiers, or a baseline above max', () => {
    const bad = (edit: (l: Record<string, unknown>) => void, field: RegExp) => {
      const link = JSON.parse(JSON.stringify(content.link)) as Record<string, unknown>;
      edit(link);
      expect(() => loadContent({ link })).toThrow(field);
    };
    bad((l) => (l.tiers = [33, 30, 90]), /link\.json.*tiers\.1/);
    bad((l) => (l.tiers = [33, 66]), /link\.json.*tiers/);
    bad((l) => (l.tiers = [33, 66, 120]), /link\.json.*tiers\.2/);
    bad((l) => (l.baseline = 101), /link\.json.*baseline/);
    bad((l) => (l.tierMods = (l.tierMods as unknown[]).slice(0, 3)), /link\.json.*tierMods/);
    bad((l) => (l.tierNames = ['', 'Synced', 'Deep']), /link\.json.*tierNames/);
    bad((l) => (l.phaseMinTier = 4), /link\.json.*phaseMinTier/);
    bad((l) => (l.relic = { ...(l.relic as object), guardCooldown: [6] }), /link\.json.*relic\.guardCooldown/);
  });

  it('enemies.json jam has no rate of its own: link.json loss.jammerPerSec is the one number', () => {
    expect(content.enemies.kinds.jammer.jam).toEqual({ radius: 6.5 });
  });
});

describe('depth and tiers', () => {
  it('starts at baseline 20, tier 0', () => {
    const s = createState(content);
    expect(s.link).toEqual({ depth: 20, tier: 0, pullAway: 0 });
  });

  it('tierOf counts the thresholds at or below the depth', () => {
    expect([0, 32.9, 33, 65.9, 66, 89.9, 90, 100].map((d) => tierOf(d, content))).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it('tierMods gives the row for the current tier, as a copy', () => {
    const s = fighting(70);
    expect(tierMods(s, content)).toEqual(content.link.tierMods[2]);
    tierMods(s, content).moveSpeed = 99;
    expect(content.link.tierMods[2].moveSpeed).toBe(1.2);
    addDepth(s, 30, content);
    expect(tierMods(s, content).damageTaken).toBe(0.7);
  });

  it('hit adds 2, finisher 4, kill 5', () => {
    const s = fighting(40);
    const pos = { x: 0, z: 0 };
    depthFromEvents(s, [{ type: 'hit', targetId: 1, damage: 10, pos }], content);
    expect(s.link.depth).toBe(42);
    depthFromEvents(s, [{ type: 'hit', targetId: 1, damage: 18, pos, finisher: true }], content);
    expect(s.link.depth).toBe(46);
    depthFromEvents(s, [{ type: 'enemyDied', id: 1, kind: 'rusher', pos }], content);
    expect(s.link.depth).toBe(51);
    // a killing hit counts both; other events give nothing
    depthFromEvents(s, [{ type: 'hit', targetId: 2, damage: 10, pos }, { type: 'enemyDied', id: 2, kind: 'rusher', pos }, { type: 'dash' }, { type: 'swing', step: 1 }], content);
    expect(s.link.depth).toBe(58);
  });

  it('a real combo through step(): two hits and a finisher add 2 + 2 + 4', () => {
    const s = fighting(40);
    s.arena.pillars = [];
    s.player.pos = { x: 8, z: 6 };
    s.enemies.push({ id: 999, kind: 'rusher', pos: { x: 9, z: 6 }, hp: 1000, maxHp: 1000, radius: 0.4, state: 'recover', t: 99, aimDir: { x: -1, z: 0 } });
    const events: GameEvent[] = [];
    for (let i = 0; i < 60; i++) events.push(...step(s, { ...idle, attack: i < 40 }, DT, content));
    const hits = events.filter((e) => e.type === 'hit');
    expect(hits.slice(0, 3).map((e) => (e.type === 'hit' ? !!e.finisher : null))).toEqual([false, false, true]);
    const gained = hits.reduce((a, e) => a + (e.type === 'hit' && e.finisher ? 4 : 2), 0);
    expect(s.link.depth).toBe(40 + gained);
  });

  it('depth clamps to 0..100', () => {
    const s = fighting(95);
    addDepth(s, 50, content);
    expect(s.link.depth).toBe(100);
    depthFromEvents(s, [{ type: 'enemyDied', id: 1, kind: 'elite', pos: { x: 0, z: 0 } }], content);
    expect(s.link.depth).toBe(100);
    addDepth(s, -500, content);
    expect(s.link.depth).toBe(0);
    addDepth(s, Number.NaN, content);
    expect(s.link.depth).toBe(0);
  });

  it('crossing 33/66/90 emits tierUp 1/2/3 once each', () => {
    const s = fighting(30);
    const events: GameEvent[] = [];
    // climb 1 depth at a time well past the top, then sit there
    for (let i = 0; i < 80; i++) events.push(...addDepth(s, 1, content));
    expect(tierEvents(events)).toEqual([
      { type: 'tierUp', tier: 1 },
      { type: 'tierUp', tier: 2 },
      { type: 'tierUp', tier: 3 },
    ]);
    expect(s.link.tier).toBe(3);
    // landing exactly on a threshold counts
    const t = fighting(32);
    expect(addDepth(t, 1, content)).toEqual([{ type: 'tierUp', tier: 1 }]);
  });

  it('falling below a threshold emits tierDown', () => {
    const s = fighting(91);
    expect(addDepth(s, -0.5, content)).toEqual([]);
    expect(addDepth(s, -1, content)).toEqual([{ type: 'tierDown', tier: 2 }]);
    expect(s.link.tier).toBe(2);
    // a big drop in one go: one event per threshold, in order
    expect(addDepth(s, -80, content)).toEqual([
      { type: 'tierDown', tier: 1 },
      { type: 'tierDown', tier: 0 },
    ]);
  });

  it('taking 10 damage removes 6 depth', () => {
    const s = fighting(20);
    const ev = hurtPlayer(s, 10, undefined, content);
    expect(ev).toEqual([{ type: 'playerHurt', damage: 10 }]);
    expect(s.link.depth).toBeCloseTo(14);
    // at tier 1 the replica takes 15% less, and loses depth for what it took
    const d = fighting(50);
    expect(hurtPlayer(d, 10, undefined, content)).toEqual([{ type: 'playerHurt', damage: 8.5 }]);
    expect(d.link.depth).toBeCloseTo(50 - 0.6 * 8.5);
    // and when that crosses a threshold, the tierDown follows the hurt
    const t = fighting(36);
    expect(hurtPlayer(t, 10, undefined, content)).toEqual([{ type: 'playerHurt', damage: 8.5 }, { type: 'tierDown', tier: 0 }]);
  });

  it('jammer field removes 10/s only inside radius', () => {
    const s = fighting(80);
    s.arena.pillars = [];
    s.player.pos = { x: 8, z: 6 };
    const j = spawnEnemy(s, 'jammer', { x: 12, z: 6 }, content);
    j.state = 'chase';
    j.t = 0;
    for (let i = 0; i < 60; i++) updateEnemies(s, DT, content);
    expect(s.link.depth).toBeCloseTo(70, 6);

    // outside the radius nothing happens
    const t = fighting(80);
    jamAt(t, { x: 8 + 6.6, z: 6 }, 6.5, content.link.loss.jammerPerSec, 1, content);
    expect(t.link.depth).toBe(80);
    jamAt(t, { x: 8 + 6.4, z: 6 }, 6.5, content.link.loss.jammerPerSec, 0.5, content);
    expect(t.link.depth).toBe(75);
  });

  it('settles toward 20 at 3/s only in intro or cleared, not while fighting', () => {
    for (const status of ['intro', 'cleared'] as const) {
      const hi = fighting(50);
      hi.encounter.status = status;
      run(hi, 1);
      expect(hi.link.depth).toBeCloseTo(47, 6);
      run(hi, 20);
      expect(hi.link.depth).toBe(20); // never overshoots

      const lo = fighting(5);
      lo.encounter.status = status;
      run(lo, 2);
      expect(lo.link.depth).toBeCloseTo(11, 6);
      run(lo, 20);
      expect(lo.link.depth).toBe(20);
    }
    const f = fighting(50);
    run(f, 5);
    expect(f.link.depth).toBe(50);
  });
});

describe('pull-away', () => {
  it('pull-away: sinks 4/s, depth never above 50 for 10 s, then pullAwayEnd and cap lifted', () => {
    const s = fighting(95);
    expect(startPullAway(s, content.link.pullAway.duration)).toEqual([{ type: 'pullAwayStart' }]);
    // the cap bites on the first step: tier 3 straight down to tier 1
    const first = run(s, DT);
    expect(tierEvents(first)).toEqual([
      { type: 'tierDown', tier: 2 },
      { type: 'tierDown', tier: 1 },
    ]);
    expect(s.link.depth).toBeCloseTo(50 - 4 * DT, 6);
    // the player keeps fighting well: gains can't lift it past the cap
    const events = run(s, 10 - 2 * DT, (st) => {
      const ev = addDepth(st, 1, content);
      expect(st.link.depth).toBeLessThanOrEqual(50);
      return ev;
    });
    expect(count(events, 'pullAwayEnd')).toBe(0);
    expect(s.link.depth).toBeLessThanOrEqual(50);

    // without gains it sinks 4/s
    const q = fighting(50);
    startPullAway(q, 10);
    run(q, 5);
    expect(q.link.depth).toBeCloseTo(30, 6);
    const end = run(q, 5);
    expect(q.link.depth).toBeCloseTo(10, 6);
    expect(q.link.pullAway).toBe(0);
    expect(count(end, 'pullAwayEnd')).toBe(1);

    // cap lifted: depth can climb past 50 again
    addDepth(q, 85, content);
    expect(q.link.depth).toBeCloseTo(95, 6);
    expect(q.link.tier).toBe(3);
    expect(count(run(q, 1), 'pullAwayEnd')).toBe(0);
  });

  it('pull-away with jammer never drives depth below 0', () => {
    const s = fighting(95);
    expect(s.link.tier).toBe(3);
    startPullAway(s, 10);
    const events = run(s, 10, (st) => {
      const ev = jamAt(st, st.player.pos, 3, content.link.loss.jammerPerSec, DT, content);
      expect(st.link.depth).toBeGreaterThanOrEqual(0);
      expect(st.link.depth).toBeLessThanOrEqual(50);
      return ev;
    });
    expect(s.link.depth).toBe(0);
    expect(s.link.tier).toBe(0);
    expect(tierEvents(events)).toEqual([
      { type: 'tierDown', tier: 2 },
      { type: 'tierDown', tier: 1 },
      { type: 'tierDown', tier: 0 },
    ]);
    expect(count(events, 'pullAwayEnd')).toBe(1);
    // and it recovers when the pull-away is over
    addDepth(s, 70, content);
    expect(s.link.tier).toBe(2);
  });

  it('starting a pull-away while one is running restarts the timer without a second start event', () => {
    const s = fighting(40);
    startPullAway(s, 10);
    run(s, 4);
    expect(startPullAway(s, 10)).toEqual([]);
    expect(s.link.pullAway).toBe(10);
  });

  it('runs through step()', () => {
    const s = fighting(40);
    startPullAway(s, 1);
    const events: GameEvent[] = [];
    for (let i = 0; i < 60; i++) events.push(...step(s, idle, DT, content));
    expect(s.link.depth).toBeCloseTo(36, 6);
    expect(count(events, 'pullAwayEnd')).toBe(1);
  });
});

describe('restarts and a sim that is not running', () => {
  it('restart resets depth to 20, tier 0, pullAway 0', () => {
    const s = fighting(97);
    startPullAway(s, 10);
    step(s, idle, DT, content);
    restart(s, content);
    expect(s.link).toEqual({ depth: 20, tier: 0, pullAway: 0 });
    // after a defeat and a victory too
    for (const status of ['defeat', 'victory'] as const) {
      const t = fighting(95);
      t.encounter.status = status;
      restart(t, content);
      expect(t.link).toEqual({ depth: 20, tier: 0, pullAway: 0 });
    }
  });

  it('once the run is over, depth stays put however long the end screen is up', () => {
    for (const status of ['defeat', 'victory'] as const) {
      const s = fighting(70);
      s.encounter.status = status;
      for (let i = 0; i < 600; i++) expect(step(s, idle, DT, content)).toEqual([]);
      expect(s.link).toEqual({ depth: 70, tier: 2, pullAway: 0 });
    }
  });

  it('a 5 s frame (capped loop) cannot skip tier events', () => {
    // a 5 s gap (tab away and back) runs only MAX_FRAME of steps, so depth barely moves
    const { steps } = advance(0, 5);
    expect(steps).toBe(Math.floor(MAX_FRAME / STEP + 1e-9));
    const s = createState(content); // intro: depth settling toward 20
    addDepth(s, 75, content);
    const events: GameEvent[] = [];
    for (let i = 0; i < steps; i++) events.push(...step(s, idle, STEP, content));
    expect(s.link.depth).toBeCloseTo(95 - 3 * steps * STEP, 6);
    expect(tierEvents(events)).toEqual([]);
    // and even a jump across every threshold at once reports each tier in order
    const all = fighting(95);
    expect(addDepth(all, -95, content)).toEqual([
      { type: 'tierDown', tier: 2 },
      { type: 'tierDown', tier: 1 },
      { type: 'tierDown', tier: 0 },
    ]);
    expect(addDepth(all, 100, content)).toEqual([
      { type: 'tierUp', tier: 1 },
      { type: 'tierUp', tier: 2 },
      { type: 'tierUp', tier: 3 },
    ]);
  });
});
