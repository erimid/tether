// The relic at Tier 3 (Resonant): guard (blocks a hit) and counter-strike.
import { describe, it, expect } from 'vitest';
import { loadContent } from '../../src/content/index';
import { fixedNumbers } from './fixedNumbers';
import { createState, restart, step } from '../../src/rules/step';
import { addDepth, startPullAway } from '../../src/rules/link';
import { hurtPlayer } from '../../src/rules/movement';
import { spawnEnemy } from '../../src/rules/enemies';
import { relicActive, relicCooldowns, relicTryGuard, updateRelic } from '../../src/rules/relic';
import { damageEnemy } from '../../src/rules/weapons';
import { updateEncounters } from '../../src/rules/encounters';
import { debugForceRelic, debugJumpTo } from '../../src/rules/debug';
import type { Enemy, EnemyKind, GameEvent, GameState, InputFrame, Vec2 } from '../../src/rules/types';

const content = fixedNumbers(loadContent());
const DT = 1 / 60;

/** The player at (8, 6) facing +x (aim far to the right), in a fight, link at `depth`. */
function fight(depth: number): GameState {
  const s = createState(content);
  s.arena.pillars = [];
  s.encounter.status = 'fighting';
  s.player.pos = { x: 8, z: 6 };
  s.player.facing = { x: 1, z: 0 };
  addDepth(s, depth - s.link.depth, content);
  return s;
}

function input(extra: Partial<InputFrame> = {}): InputFrame {
  return { move: { x: 0, z: 0 }, aim: { x: 30, z: 6 }, attack: false, dash: false, phase: false, ...extra };
}

/** An active enemy that stays put (long recover) with plenty of HP. */
function enemyAt(s: GameState, pos: Vec2, kind: EnemyKind = 'rusher', hp = 1000): Enemy {
  const e = spawnEnemy(s, kind, pos, content);
  e.state = 'recover';
  e.t = 99;
  e.hp = e.maxHp = hp;
  return e;
}

const BEHIND = { pos: { x: 7, z: 6 } };
const FRONT = { pos: { x: 9, z: 6 } };
const of = (ev: GameEvent[], type: GameEvent['type']) => ev.filter((e) => e.type === type);
const tierSteps = (ev: GameEvent[], type: 'tierUp' | 'tierDown') => ev.flatMap((e) => (e.type === type ? [e.tier] : []));

describe('relic cooldowns', () => {
  it('interpolate from [at 90] to [at 100]', () => {
    expect(relicCooldowns(90, content)).toEqual({ guard: 6, counter: 4 });
    expect(relicCooldowns(95, content)).toEqual({ guard: 4.5, counter: 3 });
    expect(relicCooldowns(100, content)).toEqual({ guard: 3, counter: 2 });
    // below the band (forced): the slow end
    expect(relicCooldowns(20, content)).toEqual({ guard: 6, counter: 4 });
  });
});

describe('relic guard', () => {
  it('below tier 3 the relic never acts', () => {
    const s = fight(89);
    enemyAt(s, { x: 9, z: 6 });
    const ev = hurtPlayer(s, 10, BEHIND, content);
    expect(of(ev, 'playerHurt')).toHaveLength(1);
    expect(relicTryGuard(s, 10, BEHIND, content)).toBeNull();
    const all: GameEvent[] = [...ev];
    for (let i = 0; i < 600; i++) all.push(...updateRelic(s, DT, content));
    expect(of(all, 'relicGuard')).toHaveLength(0);
    expect(of(all, 'relicCounter')).toHaveLength(0);
    expect(s.relic).toEqual({ guardCd: 0, counterCd: 0, forced: false });
  });

  it('at tier 3 a hit from behind is blocked: no hp lost, relicGuard emitted, guardCd set to 6 at depth 90 and 3 at depth 100', () => {
    for (const [depth, cd] of [
      [90, 6],
      [100, 3],
    ] as const) {
      const s = fight(depth);
      const ev = hurtPlayer(s, 10, BEHIND, content);
      expect(ev).toEqual([{ type: 'relicGuard', pos: { x: 8, z: 6 }, from: { x: 7, z: 6 } }]);
      expect(s.player.hp).toBe(s.player.maxHp);
      expect(s.link.depth).toBe(depth);
      expect(s.relic.guardCd).toBe(cd);
    }
  });

  it('second hit within the cooldown lands normally', () => {
    const s = fight(95);
    expect(of(hurtPlayer(s, 10, BEHIND, content), 'relicGuard')).toHaveLength(1);
    for (let i = 0; i < 60; i++) updateRelic(s, DT, content);
    expect(hurtPlayer(s, 10, BEHIND, content)[0]).toEqual({ type: 'playerHurt', damage: 7 });
    expect(s.player.hp).toBeCloseTo(93);
    // once the cooldown is over it guards again
    for (let i = 0; i < 60 * 6; i++) updateRelic(s, DT, content);
    expect(of(hurtPlayer(s, 10, BEHIND, content), 'relicGuard')).toHaveLength(1);
  });

  it('a lethal hit is blocked when ready', () => {
    const s = fight(95);
    s.player.hp = 5;
    expect(of(hurtPlayer(s, 50, BEHIND, content), 'relicGuard')).toHaveLength(1);
    expect(s.player.hp).toBe(5);
    // through step(): a real lunge from behind
    const t = fight(95);
    t.player.hp = 3;
    const r = spawnEnemy(t, 'rusher', { x: 7.3, z: 6 }, content);
    r.state = 'attack';
    r.t = 0.2;
    r.aimDir = { x: 1, z: 0 };
    r.hp = 1000;
    const ev: GameEvent[] = [];
    for (let i = 0; i < 5; i++) ev.push(...step(t, input(), DT, content));
    expect(of(ev, 'relicGuard')).toHaveLength(1);
    expect(of(ev, 'playerHurt')).toHaveLength(0);
    expect(of(ev, 'defeat')).toHaveLength(0);
    expect(t.player.hp).toBeGreaterThanOrEqual(3); // nothing lost (Tier 3 regen may add a little)
    expect(r.state).toBe('recover'); // the blocked lunge is spent
  });

  it('a hit from in front is blocked only if no hit from outside the facing came in that step', () => {
    // in front alone: blocked
    const a = fight(95);
    expect(of(hurtPlayer(a, 10, FRONT, content), 'relicGuard')).toHaveLength(1);

    // the same step: a lunge from in front and a bolt from behind
    const s = fight(95);
    const r = spawnEnemy(s, 'rusher', { x: 8.6, z: 6 }, content);
    r.state = 'attack';
    r.t = 0.2;
    r.aimDir = { x: -1, z: 0 };
    r.hp = 1000;
    s.relic.counterCd = 99; // keep this about the guard
    s.projectiles.push({ id: 900, pos: { x: 7.4, z: 6 }, vel: { x: 9, z: 0 }, damage: 5, life: 2, radius: 0.15 });
    const ev = step(s, input(), DT, content);
    const guards = of(ev, 'relicGuard');
    expect(guards).toHaveLength(1);
    expect(guards[0].type === 'relicGuard' && guards[0].from.x).toBeLessThan(8); // the bolt from behind
    expect(of(ev, 'playerHurt')).toEqual([{ type: 'playerHurt', damage: 8 * 0.7 }]); // the lunge lands
    expect(s.projectiles).toHaveLength(0);

    // the lunge from in front alone, through step(): blocked
    const f = fight(95);
    const q = spawnEnemy(f, 'rusher', { x: 8.6, z: 6 }, content);
    q.state = 'attack';
    q.t = 0.2;
    q.aimDir = { x: -1, z: 0 };
    q.hp = 1000;
    const fe = step(f, input(), DT, content);
    expect(of(fe, 'relicGuard')).toHaveLength(1);
    expect(of(fe, 'playerHurt')).toHaveLength(0);
    expect(q.state).toBe('recover');
  });

  it('a guarded hit is not a close dodge: the waiting dodge is dropped', () => {
    const s = fight(95);
    const r = spawnEnemy(s, 'rusher', { x: 7.3, z: 6 }, content);
    r.state = 'attack';
    r.t = 0.2;
    r.aimDir = { x: 1, z: 0 };
    r.hp = 1000;
    s.player.dodging = [r.id];
    const ev = step(s, input(), DT, content);
    expect(of(ev, 'relicGuard')).toHaveLength(1);
    expect(of(ev, 'closeDodge')).toHaveLength(0);
    expect(s.player.dodging).toEqual([]);
  });

  it('godMode still shows guard events', () => {
    const s = fight(95);
    s.settings.godMode = true;
    expect(of(hurtPlayer(s, 10, BEHIND, content), 'relicGuard')).toHaveLength(1);
    expect(s.relic.guardCd).toBeGreaterThan(0);
    expect(hurtPlayer(s, 10, BEHIND, content)).toEqual([]);
    expect(s.player.hp).toBe(s.player.maxHp);
  });

  it('an invulnerable player is not guarded (nothing to block)', () => {
    const s = fight(95);
    s.player.invuln = 0.2;
    expect(hurtPlayer(s, 10, BEHIND, content)).toEqual([]);
    expect(s.relic.guardCd).toBe(0);
  });
});

describe('relic counter-strike', () => {
  it('counter-strike hits the nearest enemy within 2.2 for 20 damage and emits relicCounter', () => {
    const s = fight(90);
    const far = enemyAt(s, { x: 8, z: 7.8 }); // centre 1.8 away
    const near = enemyAt(s, { x: 9.2, z: 6 }); // centre 1.2 away
    const ev = updateRelic(s, DT, content);
    expect(ev[0]).toEqual({ type: 'relicCounter', targetId: near.id, from: { x: 8, z: 6 }, to: { x: 9.2, z: 6 } });
    expect(ev[1]).toMatchObject({ type: 'hit', targetId: near.id, damage: 20, relic: true });
    expect(near.hp).toBe(980);
    expect(far.hp).toBe(1000);
    expect(s.relic.counterCd).toBe(4);
  });

  it('range reaches to the enemy edge: 2.1 away is hit, 2.3 away is not; spawning enemies are ignored', () => {
    const r = content.enemies.kinds.rusher.radius;
    const s = fight(95);
    const spawning = spawnEnemy(s, 'rusher', { x: 9, z: 6 }, content);
    const out = enemyAt(s, { x: 8 + 2.3 + r, z: 6 });
    expect(updateRelic(s, DT, content)).toEqual([]);
    expect(spawning.hp).toBe(spawning.maxHp);
    const t = fight(95);
    const inside = enemyAt(t, { x: 8 + 2.1 + r, z: 6 });
    expect(of(updateRelic(t, DT, content), 'relicCounter')).toHaveLength(1);
    expect(inside.hp).toBe(980);
    expect(out.hp).toBe(1000);
  });

  it('counter respects its cooldown', () => {
    const s = fight(100);
    const e = enemyAt(s, { x: 9, z: 6 });
    const ev: GameEvent[] = [];
    for (let i = 0; i < 60 * 2 - 1; i++) ev.push(...updateRelic(s, DT, content));
    expect(of(ev, 'relicCounter')).toHaveLength(1);
    ev.push(...updateRelic(s, DT, content), ...updateRelic(s, DT, content));
    expect(of(ev, 'relicCounter')).toHaveLength(2); // 2 s at depth 100
    expect(e.hp).toBe(960);
  });

  it('fires right after a guard, at the attacker when it is in range', () => {
    const s = fight(95);
    s.relic.counterCd = 0.5; // not ready during updateRelic...
    const near = enemyAt(s, { x: 9, z: 6 });
    const attacker = enemyAt(s, { x: 7.2, z: 6.5 });
    s.relic.counterCd = 0; // ...ready when the hit comes in
    const ev = hurtPlayer(s, 10, { pos: { ...attacker.pos }, enemyId: attacker.id }, content);
    expect(ev.map((e) => e.type)).toEqual(['relicGuard', 'relicCounter', 'hit']);
    expect(attacker.hp).toBe(980);
    expect(near.hp).toBe(1000);
  });

  it('fires right after the player is hit', () => {
    const s = fight(95);
    s.relic.guardCd = 1;
    const e = enemyAt(s, { x: 9, z: 6 });
    const ev = hurtPlayer(s, 5, FRONT, content);
    expect(ev.map((x) => x.type)).toEqual(['playerHurt', 'relicCounter', 'hit']);
    expect(e.hp).toBe(980);
  });

  it('a counter kill emits enemyDied and gives no depth (it was not the player)', () => {
    const s = fight(92);
    const e = enemyAt(s, { x: 9, z: 6 }, 'rusher', 20);
    const ev = step(s, input(), DT, content);
    expect(of(ev, 'enemyDied')).toEqual([{ type: 'enemyDied', id: e.id, kind: 'rusher', pos: { x: 9, z: 6 }, relic: true }]);
    expect(s.link.depth).toBe(92);
  });
});

describe('relic limits', () => {
  it('the relic never changes InputFrame, player position or facing', () => {
    // two identical fights, one with the relic forced on; every tier moves and
    // swings alike here, so depth differences can't move the player differently
    const ce = structuredClone(content);
    ce.link.tierMods = [0, 1, 2, 3].map(() => ({ ...content.link.tierMods[2] })) as typeof ce.link.tierMods;
    const make = (forced: boolean) => {
      const s = fight(80);
      for (const [x, z] of [
        [9, 6],
        [7.2, 6],
        [8, 7.2],
      ]) {
        const e = spawnEnemy(s, 'rusher', { x, z }, content);
        e.state = 'chase';
        e.hp = e.maxHp = 1000;
      }
      debugForceRelic(s, forced);
      return s;
    };
    const a = make(false);
    const b = make(true);
    const frames: InputFrame[] = [];
    for (let i = 0; i < 240; i++) {
      frames.push(
        Object.freeze(
          input({
            move: Object.freeze({ x: Math.sin(i / 20), z: Math.cos(i / 30) }),
            aim: Object.freeze({ x: 8 + Math.cos(i / 10) * 5, z: 6 + Math.sin(i / 10) * 5 }),
            attack: i % 7 === 0,
            dash: i % 50 === 0,
          }),
        ) as InputFrame,
      );
    }
    const snapshot = JSON.stringify(frames);
    const relicEvents: GameEvent[] = [];
    for (const f of frames) {
      step(a, f, DT, ce);
      const ev = step(b, f, DT, ce);
      relicEvents.push(...ev.filter((e) => e.type === 'relicGuard' || e.type === 'relicCounter'));
      expect(b.player.pos).toEqual(a.player.pos);
      expect(b.player.facing).toEqual(a.player.facing);
      // a relic action on its own leaves the player where they are
      const before = JSON.stringify({ pos: b.player.pos, facing: b.player.facing, dash: b.player.dash, combo: b.player.combo });
      updateRelic(b, 0, ce);
      relicTryGuard(b, 1, BEHIND, ce);
      expect(JSON.stringify({ pos: b.player.pos, facing: b.player.facing, dash: b.player.dash, combo: b.player.combo })).toBe(before);
    }
    expect(JSON.stringify(frames)).toBe(snapshot);
    expect(relicEvents.length).toBeGreaterThan(0);
  });

  it('dropping below 90 stops the relic immediately', () => {
    // the hit that takes it below 90 brings no counter, though one is ready
    const s = fight(90.5);
    s.relic.guardCd = 1;
    enemyAt(s, { x: 9, z: 6 });
    const ev = hurtPlayer(s, 10, FRONT, content);
    expect(s.link.tier).toBe(2);
    expect(ev.map((e) => e.type)).toEqual(['playerHurt', 'tierDown']);
    s.relic.guardCd = 0;
    expect(relicTryGuard(s, 10, BEHIND, content)).toBeNull();
    expect(updateRelic(s, DT, content)).toEqual([]);

    // a ship pull-away during Tier 3: the cap bites before the relic looks
    const t = fight(95);
    enemyAt(t, { x: 9, z: 6 });
    startPullAway(t, 10);
    const pe = step(t, input(), DT, content);
    expect(t.link.tier).toBe(1);
    expect(of(pe, 'relicCounter')).toHaveLength(0);
    expect(of(hurtPlayer(t, 10, BEHIND, content), 'relicGuard')).toHaveLength(0);
  });

  it('a ship pull-away at Tier 3 with a jammer nearby: capped, never below 0, no guard below Tier 3, and it all comes back', () => {
    const s = fight(100);
    s.encounter.reinforced = 99; // no other enemies arrive
    const jam = enemyAt(s, { x: 12, z: 6 }, 'jammer');
    s.relic.counterCd = 999; // only the guard is under test: keep the jammer alive
    expect(relicActive(s)).toBe(true);
    startPullAway(s, content.link.pullAway.duration);

    // the first step: depth is cut to the cap (and sinks from there), so Tier 3 is gone
    const first = step(s, input(), DT, content);
    expect(tierSteps(first, 'tierDown')).toEqual([2, 1]);
    expect(s.link.depth).toBeLessThanOrEqual(content.link.pullAway.cap);
    expect(relicActive(s)).toBe(false);

    // all through the pull-away: at most the cap, never below 0, and hits from behind are not guarded
    let lowest = s.link.depth;
    let guards = 0;
    let hurts = 0;
    const events: GameEvent[] = [];
    for (let t = DT; s.link.pullAway > 0; t += DT) {
      events.push(...step(s, input(), DT, content));
      expect(s.link.depth).toBeGreaterThanOrEqual(0);
      expect(s.link.depth).toBeLessThanOrEqual(content.link.pullAway.cap);
      lowest = Math.min(lowest, s.link.depth);
      if (Math.round(t / DT) % 60 === 0) {
        const hit = hurtPlayer(s, 1, BEHIND, content);
        guards += of(hit, 'relicGuard').length;
        hurts += of(hit, 'playerHurt').length;
        expect(s.link.depth).toBeGreaterThanOrEqual(0);
      }
    }
    expect(lowest).toBe(0); // the jammer (10/s) and the sinking (4/s) take it all the way down, and it stops there
    expect(guards).toBe(0);
    expect(hurts).toBeGreaterThan(5);
    expect(of(events, 'relicGuard')).toHaveLength(0);
    expect(of(events, 'pullAwayEnd')).toHaveLength(1);
    expect(s.link.pullAway).toBe(0);
    expect(s.link.tier).toBe(0);

    // afterwards: with the jammer dead the cap is gone, depth climbs past it to Tier 3, and the relic guards again
    damageEnemy(s, jam.id, 99999, jam.pos);
    step(s, input(), DT, content);
    const up = addDepth(s, 100, content);
    expect(tierSteps(up, 'tierUp')).toEqual([1, 2, 3]);
    expect(s.link.depth).toBe(100);
    step(s, input(), DT, content);
    expect(s.link.depth).toBeGreaterThan(content.link.pullAway.cap); // no cap, no jammer, no sinking
    expect(s.link.tier).toBe(3);
    s.relic.guardCd = 0;
    const hp = s.player.hp;
    expect(of(hurtPlayer(s, 10, BEHIND, content), 'relicGuard')).toHaveLength(1);
    expect(s.player.hp).toBe(hp);
  });

  it('restart clears cooldowns and forced', () => {
    const dirty = (s: GameState) => {
      s.relic = { guardCd: 3, counterCd: 2, forced: true };
    };
    const s = fight(95);
    dirty(s);
    restart(s, content);
    expect(s.relic).toEqual({ guardCd: 0, counterCd: 0, forced: false });

    const j = fight(95);
    dirty(j);
    debugJumpTo(j, 2, content);
    expect(j.relic).toEqual({ guardCd: 0, counterCd: 0, forced: false });

    // defeat
    const d = fight(95);
    dirty(d);
    d.player.hp = 0;
    updateEncounters(d, DT, content);
    expect(d.encounter.status).toBe('defeat');
    expect(d.relic).toEqual({ guardCd: 0, counterCd: 0, forced: false });

    // victory: the last encounter cleared
    const v = fight(95);
    v.encounter.index = content.encounters.list.length - 1;
    v.encounter.reinforced = Number.MAX_SAFE_INTEGER;
    dirty(v);
    updateEncounters(v, DT, content);
    expect(v.encounter.status).toBe('victory');
    expect(v.relic).toEqual({ guardCd: 0, counterCd: 0, forced: false });
  });

  it('debugForceRelic makes it act at any depth', () => {
    const s = fight(20);
    debugForceRelic(s, true);
    expect(hurtPlayer(s, 10, BEHIND, content)).toEqual([{ type: 'relicGuard', pos: { x: 8, z: 6 }, from: { x: 7, z: 6 } }]);
    expect(s.relic.guardCd).toBe(6);
    const e = enemyAt(s, { x: 9, z: 6 });
    expect(of(updateRelic(s, DT, content), 'relicCounter')).toHaveLength(1);
    expect(e.hp).toBe(980);
    debugForceRelic(s, false);
    s.relic = { guardCd: 0, counterCd: 0, forced: false };
    expect(of(hurtPlayer(s, 10, BEHIND, content), 'playerHurt')).toHaveLength(1);
    expect(updateRelic(s, DT, content)).toEqual([]);
  });
});
