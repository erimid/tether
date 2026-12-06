// Player weapons: the arc cutter melee combo and the phase step.
import type { Content, GameEvent, GameState, InputFrame, Vec2 } from './types';
import { slideDir, sweepCircle } from './movement';
import { tierMods } from './link';

/** Timer leftovers below this count as zero. */
const EPS = 1e-9;

function tick(t: number, dt: number): number {
  const v = t - dt;
  return v < EPS ? 0 : v;
}

function unit(v: Vec2): Vec2 | null {
  const l = Math.hypot(v.x, v.z);
  return l > 1e-6 ? { x: v.x / l, z: v.z / l } : null;
}

/** Direction from the player to the aim point, or the current facing if they coincide. */
function aimDir(s: GameState, aim: Vec2): Vec2 {
  const p = s.player;
  return unit({ x: aim.x - p.pos.x, z: aim.z - p.pos.z }) ?? { ...p.facing };
}

/** Distance from `q` to the segment a-b. */
function segmentDistance(q: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const len2 = abx * abx + abz * abz;
  const u = len2 > 0 ? Math.min(1, Math.max(0, ((q.x - a.x) * abx + (q.z - a.z) * abz) / len2)) : 0;
  return Math.hypot(q.x - (a.x + abx * u), q.z - (a.z + abz * u));
}

/**
 * Deals `amount` damage to enemy `id`. `pos` is where the hit landed, for effects.
 * Emits `hit`, plus `enemyDied` (and sets the enemy's state to 'dead', HP to 0)
 * when its HP reaches 0 or below. Dead, spawning and unknown enemies can't be hit:
 * nothing changes and no events are returned.
 */
export function damageEnemy(s: GameState, id: number, amount: number, pos: Vec2): GameEvent[] {
  const e = s.enemies.find((x) => x.id === id);
  if (!e || e.state === 'dead' || e.state === 'spawning') return [];
  e.hp -= amount;
  const events: GameEvent[] = [{ type: 'hit', targetId: id, damage: amount, pos: { ...pos } }];
  if (e.hp <= 0) {
    e.hp = 0;
    e.state = 'dead';
    events.push({ type: 'enemyDied', id, kind: e.kind, pos: { ...e.pos } });
  }
  return events;
}

const hittable = (s: GameState) => s.enemies.filter((e) => e.state !== 'dead' && e.state !== 'spawning');

/**
 * Arc cutter combo and phase step, for one fixed step. Mutates `s`.
 *
 * Combo: an attack press swings as soon as `combo.cooldown` is 0. Hits go 1, 2, 3;
 * after each of hits 1 and 2 there is a `betweenHits` gap, and a press within
 * `chainWindow` of the last swing continues the combo (otherwise it starts again
 * at hit 1). After hit 3 comes `recovery`, then the combo restarts at hit 1. A
 * press during the between-hits gap is queued and swings when the gap ends; a
 * press during recovery is dropped. Holding attack (pressed every frame) therefore
 * swings 1, 2, 3, recovers, and repeats, never more than one swing per gap.
 * A swing is instant: it hits each live enemy inside the arc once, the arc being
 * `arcDeg` wide around the aim direction (measured to the enemy's centre) with
 * `range` measured to the enemy's edge. Hit 3 knocks survivors `finisherKnockback`
 * (times the kind's `knockbackTaken` from enemies.json) away from the player,
 * stopped by walls and pillars.
 * The link tier speeds the combo up and strengthens the finisher: `betweenHits`
 * and `recovery` are divided by the tier's `attackSpeed`, and hit 3's damage is
 * multiplied by its `finisherDamage` (link.json tierMods; content never changes).
 *
 * Phase step: when pressed and off cooldown, it is denied (`phaseDenied`) while
 * the link's tier is below link.json `phaseMinTier`. Otherwise it
 * moves the player the full `distance` toward the aim point (even if the aim
 * point is nearer), stopping at the first wall or pillar in the way; if that
 * stops it short, it slides along the surface instead (see phaseDestination).
 * If it would still travel less than `minTravel`, it is denied too
 * (`phaseDenied` with `blocked`), costing nothing and starting no cooldown.
 * It never spends depth. Every live enemy whose edge is within `pathRadius` of the travelled path is
 * damaged once; kills it makes are marked `phase` on `enemyDied` (they give the
 * link `gain.phaseKill` instead of `gain.kill`). Then `invuln` seconds of invulnerability and a `cooldown`. A press
 * during the cooldown does nothing at all (no event): the cooldown is short and the
 * "no" cue is kept for the cases the player can fix (link not deep enough, blocked).
 * A running dash is cancelled by a phase step, so the step lands where it says.
 *
 * Does nothing while the player is dead.
 */
export function updateWeapons(s: GameState, input: InputFrame, dt: number, c: Content): GameEvent[] {
  const events: GameEvent[] = [];
  const p = s.player;
  const cb = p.combo;

  cb.cooldown = tick(cb.cooldown, dt);
  cb.window = tick(cb.window, dt);
  p.phase.cooldown = tick(p.phase.cooldown, dt);

  if (cb.step === 3 && cb.cooldown === 0) cb.step = 0; // recovery over
  if ((cb.step === 1 || cb.step === 2) && cb.window === 0) {
    cb.step = 0; // chain window missed
    cb.queued = false;
  }

  if (p.hp <= 0) return events;

  if (input.phase && p.phase.cooldown === 0) events.push(...phaseStep(s, input, c));

  if (input.attack && cb.cooldown > 0 && cb.step !== 3) cb.queued = true;
  if ((input.attack || cb.queued) && cb.cooldown === 0) events.push(...swing(s, input, c));

  return events;
}

function swing(s: GameState, input: InputFrame, c: Content): GameEvent[] {
  const cfg = c.weapons.arcCutter;
  const p = s.player;
  const cb = p.combo;
  const next = (cb.step + 1) as 1 | 2 | 3;
  cb.step = next;
  const mods = tierMods(s, c);
  cb.cooldown = (next === 3 ? cfg.recovery : cfg.betweenHits) / mods.attackSpeed;
  cb.window = cfg.chainWindow;
  cb.queued = false;

  const events: GameEvent[] = [{ type: 'swing', step: next }];
  const dir = aimDir(s, input.aim);
  const cosHalf = Math.cos(((cfg.arcDeg / 2) * Math.PI) / 180);
  const damage = cfg.damage[next - 1] * (next === 3 ? mods.finisherDamage : 1);

  for (const e of hittable(s)) {
    const to = { x: e.pos.x - p.pos.x, z: e.pos.z - p.pos.z };
    const d = Math.hypot(to.x, to.z);
    if (d - e.radius > cfg.range) continue;
    if (d > 1e-6 && (to.x * dir.x + to.z * dir.z) / d < cosHalf - EPS) continue;
    const dealt = damageEnemy(s, e.id, damage, e.pos);
    if (next === 3) for (const ev of dealt) if (ev.type === 'hit') ev.finisher = true;
    events.push(...dealt);
    // each enemy kind takes its own share of the knockback (enemies.json knockbackTaken)
    const knockback = cfg.finisherKnockback * c.enemies.kinds[e.kind].knockbackTaken;
    if (next === 3 && e.state !== 'dead' && knockback > 0) {
      const away = unit(to) ?? dir;
      e.pos = sweepCircle(s, e.pos, away, knockback, e.radius);
    }
  }
  return events;
}

function phaseStep(s: GameState, input: InputFrame, c: Content): GameEvent[] {
  const cfg = c.weapons.phaseStep;
  const p = s.player;
  // needs a deep enough link (link.json phaseMinTier); it never spends any
  if (s.link.tier < c.link.phaseMinTier) return [{ type: 'phaseDenied' }];

  // where it lands, worked out before anything is spent
  const from = { ...p.pos };
  const minTravel = Math.min(cfg.minTravel, cfg.distance);
  const to = phaseDestination(s, from, aimDir(s, input.aim), cfg.distance, p.radius, minTravel);
  if (Math.hypot(to.x - from.x, to.z - from.z) < minTravel - EPS) return [{ type: 'phaseDenied', blocked: true }];

  p.pos = { ...to };
  p.dash.active = 0;
  p.invuln = Math.max(p.invuln, cfg.invuln);
  p.phase.cooldown = cfg.cooldown;

  const events: GameEvent[] = [{ type: 'phase', from, to: { ...to } }];
  for (const e of hittable(s)) {
    if (segmentDistance(e.pos, from, to) - e.radius <= cfg.pathRadius + EPS) {
      for (const ev of damageEnemy(s, e.id, cfg.damage, e.pos)) {
        if (ev.type === 'enemyDied') ev.phase = true;
        events.push(ev);
      }
    }
  }
  return events;
}

/**
 * Where a phase step from `from` along `dir` ends. A straight sweep first; if a
 * wall or pillar stops it before `minTravel` (the player is up against it), and
 * sliding along that surface gets further, it slides instead: the step keeps only the part of the aim that
 * runs along the surface, so a glancing aim travels nearly the full distance and
 * a dead-on one barely moves (and is then refused by the caller). The slide is
 * swept from `from` too, so the step is always one straight, clear line.
 */
function phaseDestination(s: GameState, from: Vec2, dir: Vec2, distance: number, radius: number, minTravel: number): Vec2 {
  const straight = sweepCircle(s, from, dir, distance, radius);
  const travelled = Math.hypot(straight.x - from.x, straight.z - from.z);
  if (travelled >= minTravel - EPS) return straight;
  const along = slideDir(s, straight, dir, radius);
  const keep = Math.hypot(along.x, along.z);
  const slideUnit = unit(along);
  if (!slideUnit) return straight;
  const slid = sweepCircle(s, from, slideUnit, distance * keep, radius);
  const slidTravel = Math.hypot(slid.x - from.x, slid.z - from.z);
  return slidTravel > travelled ? slid : straight;
}
