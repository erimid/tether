// Player movement, dash, collision with the arena and pillars, and health.
import type { Content, GameEvent, GameState, InputFrame, Vec2 } from './types';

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
 * Advances the player's facing, dash and position by `dt` seconds. Mutates `s`.
 * Dash: if pressed and off cooldown, the player travels `dash.distance` along the
 * move direction (or facing, with no move input) over `dash.duration`, ignoring
 * move input, and is invulnerable for the dash.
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
    p.pos.x += move.x * cfg.speed * dt;
    p.pos.z += move.z * cfg.speed * dt;
    p.invuln = Math.max(0, p.invuln - dt);
  }
  if (p.invuln < 1e-9) p.invuln = 0; // no lingering floating-point invulnerability


  resolveCollisions(s, p.pos, p.radius);
  return events;
}

/** Deals damage to the player unless invulnerable or in god mode. HP never goes below 0. */
export function hurtPlayer(s: GameState, damage: number): GameEvent[] {
  const p = s.player;
  if (damage <= 0 || p.invuln > 0 || s.settings.godMode || p.hp <= 0) return [];
  p.hp = Math.max(0, p.hp - damage);
  return [{ type: 'playerHurt', damage }];
}
