// Player movement, dash, collision with the arena and pillars, and health.
import type { Content, GameEvent, GameState, HitSource, InputFrame, Vec2 } from './types';
import { addDepth, tierMods } from './link';
import { relicCounter, relicTryGuard } from './relic';

function len(v: Vec2): number {
  return Math.hypot(v.x, v.z);
}

/** Unit vector, or null for a (near) zero vector. */
function norm(v: Vec2): Vec2 | null {
  const l = len(v);
  return l > 1e-6 ? { x: v.x / l, z: v.z / l } : null;
}

/** Keeps a circle of `radius` inside the arena and outside every pillar. Mutates `pos`. */
export function resolveCollisions(s: GameState, pos: Vec2, radius: number): void {
  for (const p of s.arena.pillars) {
    const dx = pos.x - p.pos.x;
    const dz = pos.z - p.pos.z;
    const min = p.r + radius;
    const d = Math.hypot(dx, dz);
    if (d < min) {
      // exactly on the centre: push out along +x
      const nx = d > 1e-9 ? dx / d : 1;
      const nz = d > 1e-9 ? dz / d : 0;
      pos.x = p.pos.x + nx * min;
      pos.z = p.pos.z + nz * min;
    }
  }
  pos.x = Math.min(Math.max(pos.x, radius), s.arena.w - radius);
  pos.z = Math.min(Math.max(pos.z, radius), s.arena.d - radius);
}

/**
 * Swept move: slides a circle of `radius` from `from` along the unit vector `dir`
 * for up to `distance`, stopping where it would first touch the arena edge or a
 * pillar. Never passes through a pillar, however far it travels in one go, and
 * never ends inside geometry. Moving away from a pillar it already touches is
 * allowed. Returns the end point (a new object; `from` is not changed).
 */
export function sweepCircle(s: GameState, from: Vec2, dir: Vec2, distance: number, radius: number): Vec2 {
  const EPS = 1e-9;
  let t = Math.max(0, distance);
  // arena: the centre must stay inside [radius, size - radius] on each axis
  const lo = { x: radius, z: radius };
  const hi = { x: s.arena.w - radius, z: s.arena.d - radius };
  for (const k of ['x', 'z'] as const) {
    if (dir[k] > EPS) t = Math.min(t, (hi[k] - from[k]) / dir[k]);
    else if (dir[k] < -EPS) t = Math.min(t, (lo[k] - from[k]) / dir[k]);
  }
  t = Math.max(0, t);
  // pillars: first contact of the ray with the pillar grown by `radius`
  for (const p of s.arena.pillars) {
    const R = p.r + radius;
    const mx = from.x - p.pos.x;
    const mz = from.z - p.pos.z;
    const b = mx * dir.x + mz * dir.z; // < 0 means heading towards the centre
    const cc = mx * mx + mz * mz - R * R;
    if (b >= 0) continue;
    if (cc <= 0) {
      t = 0; // already touching and pushing in: don't move
      continue;
    }
    const disc = b * b - cc;
    if (disc <= 0) continue; // misses, or only grazes
    const hit = -b - Math.sqrt(disc);
    if (hit < t) t = Math.max(0, hit);
  }
  const end = { x: from.x + dir.x * t, z: from.z + dir.z * t };
  resolveCollisions(s, end, radius); // floating-point safety: never end a hair inside
  return end;
}

/**
 * The part of `dir` that does not push into a wall or pillar the circle at `pos`
 * is touching (within `touch`), for sliding along what blocked a sweep. Not
 * normalised: its length is how much of the move survives (0 when blocked
 * dead-on or wedged into a corner). Returns a new object.
 */
export function slideDir(s: GameState, pos: Vec2, dir: Vec2, radius: number, touch = 1e-6): Vec2 {
  const d = { x: dir.x, z: dir.z };
  // walls first, then pillars, then walls again (a pillar beside a wall can turn
  // the slide back into the wall)
  const walls = (): void => {
    if (pos.x <= radius + touch && d.x < 0) d.x = 0;
    if (pos.x >= s.arena.w - radius - touch && d.x > 0) d.x = 0;
    if (pos.z <= radius + touch && d.z < 0) d.z = 0;
    if (pos.z >= s.arena.d - radius - touch && d.z > 0) d.z = 0;
  };
  walls();
  for (const p of s.arena.pillars) {
    const nx = pos.x - p.pos.x;
    const nz = pos.z - p.pos.z;
    const dist = Math.hypot(nx, nz);
    if (dist < 1e-9 || dist > p.r + radius + touch) continue;
    const into = (d.x * nx + d.z * nz) / dist; // < 0: heading into the pillar
    if (into < 0) {
      d.x -= (into * nx) / dist;
      d.z -= (into * nz) / dist;
    }
  }
  walls();
  return d;
}

/**
 * Advances the player's facing, dash and position by `dt` seconds. Mutates `s`.
 * Dash: if pressed and off cooldown, the player travels `dash.distance` along the
 * move direction (or facing, with no move input) over `dash.duration`, ignoring
 * move input, and is invulnerable for the dash.
 * Walking speed is player.json `speed` times the link tier's `moveSpeed`; the
 * dash itself (distance, duration) is the same at every tier.
 */
export function movePlayer(s: GameState, input: InputFrame, dt: number, c: Content): GameEvent[] {
  const events: GameEvent[] = [];
  const p = s.player;
  const cfg = c.player;

  p.dash.cooldown = Math.max(0, p.dash.cooldown - dt);

  const toAim = norm({ x: input.aim.x - p.pos.x, z: input.aim.z - p.pos.z });
  if (toAim) p.facing = toAim;

  let move = { x: input.move.x, z: input.move.z };
  if (len(move) > 1) move = norm(move)!;

  if (input.dash && p.dash.active <= 0 && p.dash.cooldown <= 0) {
    p.dash.dir = norm(move) ?? { ...p.facing };
    p.dash.active = cfg.dash.duration;
    p.dash.cooldown = cfg.dash.cooldown;
    p.invuln = Math.max(p.invuln, cfg.dash.duration);
    events.push({ type: 'dash' });
  }

  if (p.dash.active > 0) {
    const t = Math.min(dt, p.dash.active);
    const speed = cfg.dash.distance / cfg.dash.duration;
    p.pos.x += p.dash.dir.x * speed * t;
    p.pos.z += p.dash.dir.z * speed * t;
    p.dash.active = p.dash.active - dt < 1e-9 ? 0 : p.dash.active - dt;
    // invuln lasts until the dash has fully finished
    p.invuln = Math.max(p.invuln - dt, p.dash.active > 0 ? p.dash.active : 0);
  } else {
    const speed = cfg.speed * tierMods(s, c).moveSpeed;
    p.pos.x += move.x * speed * dt;
    p.pos.z += move.z * speed * dt;
    p.invuln = Math.max(0, p.invuln - dt);
  }
  if (p.invuln < 1e-9) p.invuln = 0; // no lingering floating-point invulnerability

  resolveCollisions(s, p.pos, p.radius);
  return events;
}

/**
 * Deals damage to the player from `source` (the attacker or bolt position, and
 * the attacker's id when known). Nothing happens while invulnerable or at 0 HP.
 * Then the relic gets its chance to block the hit (relicTryGuard: its events
 * come back instead, and no HP is lost); this comes before god mode, so god
 * mode still shows the guard. Otherwise, unless in god mode, the link tier's
 * `damageTaken` scales the damage (Tier 2 takes 25% less); `playerHurt`
 * reports the damage actually taken. HP never goes below 0. Damage taken pulls
 * the link's depth down by `loss.perDamage` per point actually taken (plus any
 * tier events that causes, after `playerHurt`); then, if the relic is still
 * active and its counter ready, it strikes back (relicCounter).
 */
export function hurtPlayer(s: GameState, damage: number, source: HitSource | undefined, c: Content): GameEvent[] {
  const p = s.player;
  if (damage <= 0 || p.invuln > 0 || p.hp <= 0) return [];
  const guarded = relicTryGuard(s, damage, source, c);
  if (guarded) return guarded;
  if (s.settings.godMode) return [];
  const taken = damage * tierMods(s, c).damageTaken;
  if (taken <= 0) return [];
  p.hp = Math.max(0, p.hp - taken);
  return [
    { type: 'playerHurt', damage: taken },
    ...addDepth(s, -c.link.loss.perDamage * taken, c),
    ...relicCounter(s, source?.enemyId, c),
  ];
}
