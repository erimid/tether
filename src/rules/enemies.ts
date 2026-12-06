// Enemy behaviour (rusher, shooter, jammer, elite) and enemy projectiles.
// What each kind does comes from its sections in enemies.json (see
// EnemyKindContent): `lunge` = melee rusher, `bolt` + `keepAway` = shooter,
// `keepAway` alone = hangs back, `jam` = an aura that pulls the link's depth down.
import type { Content, Enemy, EnemyKind, GameEvent, GameState, HitSource, Projectile, Vec2 } from './types';
import type { EnemyKindContent } from '../content/index';
import { hurtPlayer, resolveCollisions, sweepCircle } from './movement';
import { jamAt } from './link';

/** Timer and distance leftovers below this count as zero. */
const EPS = 1e-9;

function tick(t: number, dt: number): number {
  const v = t - dt;
  return v < EPS ? 0 : v;
}

function unit(v: Vec2): Vec2 | null {
  const l = Math.hypot(v.x, v.z);
  return l > 1e-6 ? { x: v.x / l, z: v.z / l } : null;
}

const active = (e: Enemy) => e.state !== 'spawning' && e.state !== 'dead';

/** Distance from `q` to the segment a-b. */
function segmentDistance(q: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const len2 = abx * abx + abz * abz;
  const u = len2 > 0 ? Math.min(1, Math.max(0, ((q.x - a.x) * abx + (q.z - a.z) * abz) / len2)) : 0;
  return Math.hypot(q.x - (a.x + abx * u), q.z - (a.z + abz * u));
}

/** True when a circle of `radius` moving from `a` to `b` touches no pillar. */
function clearOfPillars(s: GameState, a: Vec2, b: Vec2, radius: number): boolean {
  return s.arena.pillars.every((pl) => segmentDistance(pl.pos, a, b) > pl.r + radius);
}

/** An attack aimed at the player: `remaining` seconds until it lands, `hits` whether the player is in its way right now. */
export interface Threat {
  id: number;
  remaining: number;
  hits: boolean;
}

/**
 * Every attack aimed at the player that is winding up or under way, with the
 * seconds until it lands and whether it would hit the player where they stand.
 * - A lunge winding up: `remaining` is the windup left; it hits if the player is
 *   in its lane (its full `distance` along the locked aim, stopped by walls and
 *   pillars). A lunge under way: `remaining` 0, same lane check for what's left.
 * - A shooter winding up: windup left plus the bolt's flight time; it hits
 *   unless a pillar is in the way or the bolt would fizzle first (it tracks you).
 * - A bolt in flight (id = the projectile's id): seconds until it touches the
 *   player on its course (or until its closest pass, when it won't); it hits if
 *   it reaches the player before a pillar or the end of its `life`.
 * Pure: changes nothing.
 */
export function threatsTo(s: GameState, c: Content): Threat[] {
  const p = s.player;
  const out: Threat[] = [];
  for (const e of s.enemies) {
    if (e.state !== 'windup' && e.state !== 'attack') continue;
    const k = c.enemies.kinds[e.kind];
    if (k.lunge) {
      const L = k.lunge;
      const reach = e.state === 'windup' ? L.distance : (L.distance / L.duration) * e.t;
      const end = sweepCircle(s, e.pos, e.aimDir, reach, e.radius);
      const hits = segmentDistance(p.pos, e.pos, end) <= e.radius + p.radius;
      out.push({ id: e.id, remaining: e.state === 'windup' ? e.t : 0, hits });
    } else if (k.bolt && e.state === 'windup') {
      const B = k.bolt;
      const { d, dir } = toPlayer(s, e);
      const startOff = e.radius + B.radius;
      const flight = Math.max(0, d - startOff - p.radius - B.radius) / B.speed;
      const start = { x: e.pos.x + dir.x * startOff, z: e.pos.z + dir.z * startOff };
      const hits = flight <= B.life && clearOfPillars(s, start, p.pos, B.radius);
      out.push({ id: e.id, remaining: e.t + flight, hits });
    }
  }
  for (const pr of s.projectiles) {
    const rx = p.pos.x - pr.pos.x;
    const rz = p.pos.z - pr.pos.z;
    const a = pr.vel.x * pr.vel.x + pr.vel.z * pr.vel.z;
    const along = rx * pr.vel.x + rz * pr.vel.z; // > 0: heading toward the player
    const R = p.radius + pr.radius;
    const cc = rx * rx + rz * rz - R * R;
    let t = -1; // seconds until it touches the player, -1 = never
    if (cc <= 0) t = 0;
    else if (a > 0 && along > 0 && along * along - a * cc >= 0) t = (along - Math.sqrt(along * along - a * cc)) / a;
    if (t >= 0) {
      const at = { x: pr.pos.x + pr.vel.x * t, z: pr.pos.z + pr.vel.z * t };
      const hits = t <= pr.life + EPS && clearOfPillars(s, pr.pos, at, pr.radius);
      out.push({ id: pr.id, remaining: t, hits });
    } else {
      out.push({ id: pr.id, remaining: a > 0 ? Math.max(0, along / a) : 0, hits: false });
    }
  }
  return out;
}

/**
 * Close dodges, part 1. Call once per step after the player's dash and phase
 * step (with `threats` = threatsTo() from before them, and the step's events so
 * far). First forgets waiting dodges whose attack is gone (enemy dead or no
 * longer attacking, bolt removed). Then, if a dash or phase step started this
 * step, every threat that would hit with no more than link.json
 * `closeDodgeWindow` seconds to go starts waiting for its miss (at most once
 * per attack). The `closeDodge` itself comes from the attack's end (see
 * updateEnemies, updateProjectiles).
 */
export function startDodges(s: GameState, threats: readonly Threat[], events: readonly GameEvent[], c: Content): void {
  const p = s.player;
  p.dodging = p.dodging.filter(
    (id) =>
      s.projectiles.some((pr) => pr.id === id) ||
      s.enemies.some((e) => e.id === id && (e.state === 'windup' || e.state === 'attack')),
  );
  if (!events.some((ev) => ev.type === 'dash' || ev.type === 'phase')) return;
  for (const t of threats) {
    if (t.hits && t.remaining <= c.link.closeDodgeWindow + EPS && !p.dodging.includes(t.id)) p.dodging.push(t.id);
  }
}

/**
 * An attack reaching the player: hurtPlayer, plus whether it `landed` (hurt the
 * player, was blocked by the relic, or is held for the relic's guard; see
 * relicTryGuard). A landed attack is spent: a lunge stops, a bolt is gone, and
 * a close dodge waiting on it is dropped. A hit the relic guarded counts as
 * landed, not as a miss: the player didn't avoid it.
 */
function strikePlayer(s: GameState, damage: number, source: HitSource, c: Content): { events: GameEvent[]; landed: boolean } {
  const heldBefore = s.relic.held?.length ?? 0;
  const events = hurtPlayer(s, damage, source, c);
  return { events, landed: events.length > 0 || (s.relic.held?.length ?? 0) > heldBefore };
}

/** Close dodges, part 2: attack `id` is over. If a dodge was waiting on it and it missed, that's a `closeDodge`. */
function endAttack(s: GameState, id: number, hit: boolean): GameEvent[] {
  const p = s.player;
  const i = p.dodging.indexOf(id);
  if (i < 0) return [];
  p.dodging.splice(i, 1);
  return hit ? [] : [{ type: 'closeDodge', pos: { ...p.pos } }];
}

/**
 * Adds a new enemy of `kind` at `pos` with a fresh id from `s.nextId`, in the
 * `spawning` state for `spawnDuration` seconds (no collision, can't act or be
 * hit), facing the player. Returns it.
 */
export function spawnEnemy(s: GameState, kind: EnemyKind, pos: Vec2, c: Content): Enemy {
  const k = c.enemies.kinds[kind];
  const e: Enemy = {
    id: s.nextId++,
    kind,
    pos: { ...pos },
    hp: k.hp,
    maxHp: k.hp,
    radius: k.radius,
    state: 'spawning',
    t: c.enemies.spawnDuration,
    aimDir: unit({ x: s.player.pos.x - pos.x, z: s.player.pos.z - pos.z }) ?? { x: 1, z: 0 },
  };
  s.enemies.push(e);
  return e;
}

/**
 * Advances every enemy by `dt` seconds. Mutates `s`.
 * - Dead enemies are removed first (their `enemyDied` event has already gone out).
 * - `spawning` enemies only count down; when the timer ends they start chasing
 *   from the next step. They don't move, jam, attack or collide.
 * - Active enemies with `jam` pull the link's depth down (jamAt, link.json
 *   `loss.jammerPerSec`) while the player is in range.
 * - Melee (`lunge`): chase -> windup (telegraph) -> attack (swept lunge, contact
 *   damage at most once) -> recover -> chase. A lunge stops at the first wall or
 *   pillar, and ends early when it hurts the player. An invulnerable player is
 *   passed through unharmed.
 * - Ranged (`bolt`): keeps its distance band; when no further than `keepAway.max`
 *   it winds up (telegraph, standing still, tracking the player), fires a bolt
 *   (`shot`, id = the shooter's id) at the player's position at that moment, then
 *   keeps moving during a `cooldown`-long `recover`.
 * - Every attack emits `telegraph` (with its windup duration) when its windup starts.
 * - A lunge that ends without hurting the player pays out a waiting close dodge
 *   (`closeDodge`, see startDodges); a shooter's waiting dodge moves to its bolt.
 * - Walking enemies steer around a pillar that is in their way (steerAroundPillars)
 *   instead of pressing against it; lunges and bolts are still stopped by pillars,
 *   so a pillar stays good cover.
 * - Finally active enemies are pushed apart from each other and out of the player
 *   (simple pairwise separation), then kept inside the arena and out of pillars.
 */
export function updateEnemies(s: GameState, dt: number, c: Content): GameEvent[] {
  const events: GameEvent[] = [];
  s.enemies = s.enemies.filter((e) => e.state !== 'dead');

  for (const e of s.enemies) {
    if (e.state === 'spawning') {
      e.t = tick(e.t, dt);
      if (e.t === 0) e.state = 'chase';
      continue;
    }
    const k = c.enemies.kinds[e.kind];
    if (k.jam) events.push(...jamAt(s, e.pos, k.jam.radius, c.link.loss.jammerPerSec, dt, c));
    if (k.lunge) events.push(...melee(s, e, k, dt, c));
    else events.push(...ranged(s, e, k, dt));
  }

  separate(s);
  return events;
}

/** Distance and unit direction from the enemy to the player. */
function toPlayer(s: GameState, e: Enemy): { d: number; dir: Vec2 } {
  const v = { x: s.player.pos.x - e.pos.x, z: s.player.pos.z - e.pos.z };
  return { d: Math.hypot(v.x, v.z), dir: unit(v) ?? { ...e.aimDir } };
}

function telegraph(e: Enemy, duration: number): GameEvent {
  return { type: 'telegraph', id: e.id, kind: e.kind, duration };
}

/** Extra clearance an enemy keeps from a pillar it is walking around. */
const PILLAR_MARGIN = 0.05;

/**
 * The direction to actually walk in to head `dir` for `ahead` units without
 * running into a pillar. If a pillar blocks that straight line, the result is
 * the tangent past the pillar on the side the line already favours (or, when
 * already touching it, along its edge), so the enemy goes around instead of
 * pressing against it. With a clear line the result is `dir` itself.
 */
export function steerAroundPillars(s: GameState, pos: Vec2, dir: Vec2, ahead: number, radius: number): Vec2 {
  let best: { along: number; dir: Vec2 } | null = null;
  for (const pl of s.arena.pillars) {
    const R = pl.r + radius + PILLAR_MARGIN;
    const mx = pl.pos.x - pos.x;
    const mz = pl.pos.z - pos.z;
    const along = mx * dir.x + mz * dir.z; // how far ahead the pillar's centre is
    if (along <= 0 || along > ahead + R) continue;
    const side = dir.x * mz - dir.z * mx; // > 0: the pillar's centre is to the left of the line
    if (Math.abs(side) >= R) continue; // the line passes clear of it
    if (best && best.along <= along) continue;
    const L = Math.hypot(mx, mz);
    const turn = side > 0 ? 1 : -1; // turn away from the centre: pass on the side the line already favours
    // from the direction to the centre, turn by the tangent angle (a right angle when touching)
    const a = (L > R ? Math.asin(R / L) : Math.PI / 2) * turn;
    const cx = mx / L;
    const cz = mz / L;
    best = { along, dir: { x: cx * Math.cos(a) + cz * Math.sin(a), z: -cx * Math.sin(a) + cz * Math.cos(a) } };
  }
  return best ? best.dir : dir;
}

/** Walks `distance` towards `dir` (around any pillar within `ahead` units), then resolves collisions. */
function walk(s: GameState, e: Enemy, dir: Vec2, distance: number, ahead = distance): void {
  if (distance <= 0) return;
  dir = steerAroundPillars(s, e.pos, dir, ahead, e.radius);
  e.pos.x += dir.x * distance;
  e.pos.z += dir.z * distance;
  resolveCollisions(s, e.pos, e.radius);
}

function melee(s: GameState, e: Enemy, k: EnemyKindContent, dt: number, c: Content): GameEvent[] {
  const L = k.lunge!;
  const p = s.player;
  const { d, dir } = toPlayer(s, e);
  switch (e.state) {
    case 'chase':
      e.aimDir = dir;
      if (d <= L.triggerRange) {
        e.state = 'windup';
        e.t = L.windup;
        return [telegraph(e, L.windup)];
      }
      walk(s, e, dir, Math.min(k.speed * dt, Math.max(0, d - e.radius - p.radius)), d);
      return [];
    case 'windup':
      // aim stays locked from the windup start, so the player can sidestep
      e.t = tick(e.t, dt);
      if (e.t === 0) {
        e.state = 'attack';
        e.t = L.duration;
      }
      return [];
    case 'attack': {
      const want = (L.distance / L.duration) * Math.min(dt, e.t);
      const to = sweepCircle(s, e.pos, e.aimDir, want, e.radius);
      const moved = Math.hypot(to.x - e.pos.x, to.z - e.pos.z);
      e.pos = to;
      e.t = tick(e.t, dt);
      let events: GameEvent[] = [];
      const touching = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z) <= e.radius + p.radius;
      let hurt = false;
      if (touching) ({ events, landed: hurt } = strikePlayer(s, L.damage, { pos: { ...e.pos }, enemyId: e.id }, c));
      if (hurt || moved < want - 1e-6 || e.t === 0) {
        e.state = 'recover';
        e.t = L.recover;
        events.push(...endAttack(s, e.id, hurt));
      }
      return events;
    }
    case 'recover':
      e.t = tick(e.t, dt);
      if (e.t === 0) e.state = 'chase';
      return [];
    default:
      return [];
  }
}

/** Moves toward the `keepAway` band (or straight at the player without one). */
function keepDistance(s: GameState, e: Enemy, k: EnemyKindContent, dt: number): void {
  const { d, dir } = toPlayer(s, e);
  const stepLen = k.speed * dt;
  if (!k.keepAway) {
    walk(s, e, dir, Math.min(stepLen, Math.max(0, d - e.radius - s.player.radius)), d);
  } else if (d < k.keepAway.min) {
    walk(s, e, { x: -dir.x, z: -dir.z }, Math.min(stepLen, k.keepAway.min - d), k.keepAway.min - d);
  } else if (d > k.keepAway.max) {
    walk(s, e, dir, Math.min(stepLen, d - k.keepAway.max), d);
  }
}

function ranged(s: GameState, e: Enemy, k: EnemyKindContent, dt: number): GameEvent[] {
  const B = k.bolt;
  const { d, dir } = toPlayer(s, e);
  e.aimDir = dir;
  switch (e.state) {
    case 'chase':
      if (B && k.keepAway && d <= k.keepAway.max) {
        e.state = 'windup';
        e.t = B.windup;
        return [telegraph(e, B.windup)];
      }
      keepDistance(s, e, k, dt);
      return [];
    case 'windup':
      e.t = tick(e.t, dt);
      if (e.t === 0 && B) {
        const bolt = fireBolt(s, e, B, dir);
        // a dodge waiting on this shot now waits on the bolt
        const i = s.player.dodging.indexOf(e.id);
        if (i >= 0) s.player.dodging[i] = bolt.id;
        e.state = 'recover';
        e.t = B.cooldown;
        return [{ type: 'shot', id: e.id }];
      }
      return [];
    case 'recover':
      keepDistance(s, e, k, dt);
      e.t = tick(e.t, dt);
      if (e.t === 0) e.state = 'chase';
      return [];
    default:
      e.state = 'chase'; // ranged kinds have no 'attack' phase
      return [];
  }
}

function fireBolt(s: GameState, e: Enemy, B: NonNullable<EnemyKindContent['bolt']>, dir: Vec2): Projectile {
  const start = e.radius + B.radius;
  const pr: Projectile = {
    id: s.nextId++,
    pos: { x: e.pos.x + dir.x * start, z: e.pos.z + dir.z * start },
    vel: { x: dir.x * B.speed, z: dir.z * B.speed },
    damage: B.damage,
    life: B.life,
    radius: B.radius,
  };
  s.projectiles.push(pr);
  return pr;
}

/** Pushes overlapping active enemies apart, and out of the player. */
function separate(s: GameState): void {
  const list = s.enemies.filter(active);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const d = Math.hypot(dx, dz);
      const min = a.radius + b.radius;
      if (d >= min) continue;
      const nx = d > 1e-9 ? dx / d : 1;
      const nz = d > 1e-9 ? dz / d : 0;
      const push = (min - d) / 2;
      a.pos.x -= nx * push;
      a.pos.z -= nz * push;
      b.pos.x += nx * push;
      b.pos.z += nz * push;
    }
  }
  const p = s.player;
  for (const e of list) {
    const dx = e.pos.x - p.pos.x;
    const dz = e.pos.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    const min = e.radius + p.radius;
    if (d < min) {
      const nx = d > 1e-9 ? dx / d : 1;
      const nz = d > 1e-9 ? dz / d : 0;
      e.pos.x = p.pos.x + nx * min;
      e.pos.z = p.pos.z + nz * min;
    }
    resolveCollisions(s, e.pos, e.radius);
  }
}

/**
 * Moves enemy projectiles by `dt` seconds. Mutates `s`. A bolt that touches the
 * player deals its damage (hurtPlayer: god mode takes none) and is removed; an
 * invulnerable player (dash, phase step) lets it pass. A bolt is also removed
 * when it touches a wall or a pillar, or when its `life` runs out. A bolt with a
 * close dodge waiting on it pays it out (`closeDodge`) once it has passed the
 * player (is heading away) or is removed without hitting.
 */
export function updateProjectiles(s: GameState, dt: number, c: Content): GameEvent[] {
  const events: GameEvent[] = [];
  const p = s.player;
  s.projectiles = s.projectiles.filter((pr) => {
    const from = { ...pr.pos };
    pr.pos.x += pr.vel.x * dt;
    pr.pos.z += pr.vel.z * dt;
    pr.life -= dt;
    if (Math.hypot(pr.pos.x - p.pos.x, pr.pos.z - p.pos.z) <= p.radius + pr.radius && p.invuln <= 0) {
      // the source is where the bolt was at the start of the step: the side it came from
      const hit = strikePlayer(s, pr.damage, { pos: from }, c);
      events.push(...hit.events, ...endAttack(s, pr.id, hit.landed));
      return false;
    }
    const r = pr.radius;
    let alive = pr.life > EPS;
    if (pr.pos.x - r <= 0 || pr.pos.z - r <= 0 || pr.pos.x + r >= s.arena.w || pr.pos.z + r >= s.arena.d) alive = false;
    for (const pl of s.arena.pillars) {
      if (Math.hypot(pr.pos.x - pl.pos.x, pr.pos.z - pl.pos.z) <= pl.r + r) alive = false;
    }
    const passed = (p.pos.x - pr.pos.x) * pr.vel.x + (p.pos.z - pr.pos.z) * pr.vel.z < 0;
    if (!alive || passed) events.push(...endAttack(s, pr.id, false));
    return alive;
  });
  return events;
}
