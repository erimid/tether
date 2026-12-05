// Rule-side actions for the debug panel (src/ui/debug.ts): spawn, kill all,
// jump to an encounter, set HP and link, and keeping state copies in step
// with live tuning. Pure rules: no DOM. Each returns the events it caused;
// the caller must hand them to render, UI and audio (they don't go through step()).
import type { Content, EnemyKind, GameEvent, GameState, Vec2 } from './types';
import { spawnEnemy } from './enemies';
import { resolveCollisions } from './movement';

/** Spawns `kind` at `pos`, moved inside the arena and clear of the pillars. */
export function debugSpawn(s: GameState, kind: EnemyKind, pos: Vec2, c: Content): void {
  const r = c.enemies.kinds[kind].radius;
  const p = { ...pos };
  // twice: a pillar next to a wall can push the point back out of the arena
  resolveCollisions(s, p, r);
  resolveCollisions(s, p, r);
  spawnEnemy(s, kind, p, c);
}

/** Kills every enemy (spawning ones too) and removes enemy bolts. Emits `enemyDied` for each. */
export function debugKillAll(s: GameState): GameEvent[] {
  const events: GameEvent[] = [];
  for (const e of s.enemies) {
    if (e.state === 'dead') continue;
    e.hp = 0;
    e.state = 'dead';
    events.push({ type: 'enemyDied', id: e.id, kind: e.kind, pos: { ...e.pos } });
  }
  s.projectiles = [];
  // skip the reinforcements still to come, so the encounter clears on the next step
  s.encounter.reinforced = Number.MAX_SAFE_INTEGER;
  return events;
}

/**
 * Jumps to encounter `n` (0-based, clamped to the list): clears the room and
 * spawns it on the next step. HP and link are kept; a run that had ended is
 * back on (a downed player gets full HP so it isn't lost again at once).
 */
export function debugJumpTo(s: GameState, n: number, c: Content): void {
  const last = c.encounters.list.length - 1;
  s.enemies = [];
  s.projectiles = [];
  if (s.player.hp <= 0) s.player.hp = s.player.maxHp;
  s.encounter = { index: Math.min(last, Math.max(0, Math.floor(n))), status: 'intro', t: c.encounters.introDuration };
}

export function debugSetHp(s: GameState, hp: number): void {
  s.player.hp = Math.min(s.player.maxHp, Math.max(0, Math.round(hp)));
}

export function debugSetLink(s: GameState, v: number): void {
  s.link.value = Math.min(s.link.max, Math.max(0, v));
}

/**
 * After a live edit to the content: copies values the state took from content
 * at the start (createState) back in, so the change applies now. Today that is
 * the link maximum (`link.max`), which the meter clamps against. Enemy `hp` and
 * `radius` are copied per enemy at spawn and apply from the next spawn.
 */
export function syncTuning(s: GameState, c: Content): void {
  s.link.max = c.link.max;
  s.link.value = Math.min(s.link.value, s.link.max);
}
