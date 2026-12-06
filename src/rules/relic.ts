// The relic at the top of the link (Tier 3, Resonant): it guards the replica,
// blocking a hit, and counter-strikes enemies close by. Each action has its own
// cooldown, shorter the deeper the link is within Tier 3. No randomness: it acts
// whenever it is active and its cooldown is ready. It never touches the input,
// the player's position or facing: it only blocks hits and damages enemies.
// All numbers: link.json `relic`.
import type { Content, GameEvent, GameState, HitSource, RelicState, Vec2 } from './types';
import { damageEnemy } from './weapons';

/** Timer leftovers below this count as zero. */
const EPS = 1e-9;

/** The relic at the start of a run: both actions ready, not forced. */
export function freshRelic(): RelicState {
  return { guardCd: 0, counterCd: 0, forced: false };
}

/** Clears both cooldowns and `forced` (restart, victory, defeat, debug jumps). */
export function resetRelic(s: GameState): void {
  s.relic = freshRelic();
}

/** True while the relic acts: the link is at Tier 3, or the debug panel forces it. */
export function relicActive(s: GameState): boolean {
  return s.relic.forced || s.link.tier >= 3;
}

/**
 * The cooldowns (seconds) at `depth`: link.json `relic` pairs are
 * [at depth tiers[2], at depth max], interpolated linearly and held at the ends
 * (so a forced relic below Tier 3 uses the slow end).
 */
export function relicCooldowns(depth: number, c: Content): { guard: number; counter: number } {
  const lo = c.link.tiers[2];
  const hi = c.link.max;
  const t = hi > lo ? Math.min(1, Math.max(0, (depth - lo) / (hi - lo))) : 1;
  const at = ([a, b]: [number, number]) => a + (b - a) * t;
  return { guard: at(c.link.relic.guardCooldown), counter: at(c.link.relic.counterCooldown) };
}

/** True when `source` is more than 90 degrees from the player's facing (or unknown, or on top of them). */
function offFacing(s: GameState, source: HitSource | undefined): boolean {
  if (!source) return true;
  const p = s.player;
  const dx = source.pos.x - p.pos.x;
  const dz = source.pos.z - p.pos.z;
  if (Math.hypot(dx, dz) < 1e-6) return true;
  return dx * p.facing.x + dz * p.facing.z < 0;
}

/**
 * Asks the relic to block a hit of `damage` from `source`. Returns the events
 * (`relicGuard`, then a counter-strike if that is ready too) when it blocked,
 * `null` when it didn't (not active, guard cooling down, no damage): the hit
 * then lands as normal. hurtPlayer calls this before god mode, invulnerability
 * aside (an invulnerable player isn't hit, so there is nothing to block).
 *
 * Hits from outside the player's facing come first. Inside step() (while
 * `relic.held` is open) a hit from in front, with the guard ready, is held and
 * `[]` returned: the attack counts as landed, and at the end of the step's hits
 * (closeGuardWindow) it is blocked if no hit from outside the facing took the
 * guard in the meantime, and lands otherwise. Outside step() it is blocked at once.
 */
export function relicTryGuard(s: GameState, damage: number, source: HitSource | undefined, c: Content): GameEvent[] | null {
  if (damage <= 0 || !relicActive(s) || s.relic.guardCd > 0) return null;
  if (s.relic.held && !offFacing(s, source)) {
    s.relic.held.push({ damage, source: source && { pos: { ...source.pos }, enemyId: source.enemyId } });
    return [];
  }
  const p = s.player;
  s.relic.guardCd = relicCooldowns(s.link.depth, c).guard;
  const from = source ? { ...source.pos } : { ...p.pos };
  return [{ type: 'relicGuard', pos: { ...p.pos }, from }, ...relicCounter(s, source?.enemyId, c)];
}

/**
 * step() opens the guard window before enemies and projectiles land their hits
 * (only when the guard is active and ready), so a hit from in front can wait
 * for one from outside the facing (see relicTryGuard).
 */
export function openGuardWindow(s: GameState): void {
  if (relicActive(s) && s.relic.guardCd <= 0) s.relic.held = [];
}

/**
 * Closes the guard window and returns the held hits, in the order they came in.
 * The caller lands each through hurtPlayer: the first is blocked if the guard is
 * still ready (and the relic still active), the rest land.
 */
export function closeGuardWindow(s: GameState): { damage: number; source?: HitSource }[] {
  const held = s.relic.held ?? [];
  delete s.relic.held;
  return held;
}

/** The live enemy whose edge is nearest the player, within `counterRange`, or `preferId` if that one is in range. */
function counterTarget(s: GameState, preferId: number | undefined, c: Content) {
  const p = s.player.pos;
  let best: { e: (typeof s.enemies)[number]; d: number } | null = null;
  for (const e of s.enemies) {
    if (e.state === 'dead' || e.state === 'spawning') continue;
    const d = Math.hypot(e.pos.x - p.x, e.pos.z - p.z) - e.radius;
    if (d > c.link.relic.counterRange + EPS) continue;
    if (e.id === preferId) return e;
    if (!best || d < best.d) best = { e, d };
  }
  return best?.e ?? null;
}

/**
 * A counter-strike, if the relic is active, the counter is ready and an enemy
 * is within `counterRange` (to its edge): `counterDamage` to the attacker
 * `preferId` when it is in range, otherwise to the nearest (ties: the first in
 * the list). Emits `relicCounter`, then the `hit` (and `enemyDied`), marked `relic`.
 */
export function relicCounter(s: GameState, preferId: number | undefined, c: Content): GameEvent[] {
  if (!relicActive(s) || s.relic.counterCd > 0) return [];
  const e = counterTarget(s, preferId, c);
  if (!e) return [];
  s.relic.counterCd = relicCooldowns(s.link.depth, c).counter;
  const from: Vec2 = { ...s.player.pos };
  const to: Vec2 = { ...e.pos };
  const dealt = damageEnemy(s, e.id, c.link.relic.counterDamage, to);
  for (const ev of dealt) if (ev.type === 'hit' || ev.type === 'enemyDied') ev.relic = true;
  return [{ type: 'relicCounter', targetId: e.id, from, to }, ...dealt];
}

/**
 * Advances the relic by `dt` seconds. Mutates `s`. Both cooldowns count down at
 * every tier; then, while active, a ready counter strikes an enemy in range.
 * step() runs it after the link (so a tier lost this step already stops it) and
 * before enemies and projectiles.
 */
export function updateRelic(s: GameState, dt: number, c: Content): GameEvent[] {
  const r = s.relic;
  r.guardCd = r.guardCd - dt < EPS ? 0 : r.guardCd - dt;
  r.counterCd = r.counterCd - dt < EPS ? 0 : r.counterCd - dt;
  return relicCounter(s, undefined, c);
}
