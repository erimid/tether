// The link as a depth meter: how deeply the captain is in the replica's body.
// Fighting well takes you deeper (gains), damage and jammers pull you out
// (losses), between waves depth eases back toward the baseline, and the ship
// pulling away sinks it and caps it for a while. Depth comes in tiers; going
// deeper is pure reward (tierMods), never a cost. All numbers: link.json.
import type { Content, GameEvent, GameState, LinkState, Tier, Vec2 } from './types';
import type { TierModsContent } from '../content/index';

/** Floating-point leftovers below this count as zero (timers, depth). */
const EPS = 1e-9;

/** What the body gains at the current tier: multipliers on the base numbers, plus HP regen. */
export type TierMods = TierModsContent;

/** The tier for `depth`: how many of link.json `tiers` are at or below it (0-3). */
export function tierOf(depth: number, c: Content): Tier {
  let t = 0;
  for (const th of c.link.tiers) if (depth >= th - EPS) t++;
  return t as Tier;
}

/** The link at the start of a run: depth at the baseline, no pull-away. */
export function freshLink(c: Content): LinkState {
  return { depth: c.link.baseline, tier: tierOf(c.link.baseline, c), pullAway: 0 };
}

/** The tier effects in force now (a copy: changing it changes nothing). */
export function tierMods(s: GameState, c: Content): TierMods {
  return { ...c.link.tierMods[s.link.tier] };
}

/** The highest depth allowed right now: `max`, or the pull-away `cap` while the ship is pulling away. */
function ceiling(s: GameState, c: Content): number {
  return s.link.pullAway > 0 ? Math.min(c.link.max, c.link.pullAway.cap) : c.link.max;
}

/**
 * Clamps depth to 0..ceiling and brings `tier` in line with it. Returns one
 * `tierUp` or `tierDown` per threshold crossed, in order, so a big jump in one
 * step (or a long frame) never skips a tier beat.
 */
function settleTier(s: GameState, c: Content): GameEvent[] {
  const link = s.link;
  link.depth = Math.min(ceiling(s, c), link.depth);
  if (link.depth < EPS) link.depth = 0;
  const target = tierOf(link.depth, c);
  const events: GameEvent[] = [];
  while (link.tier < target) {
    link.tier = (link.tier + 1) as Tier;
    events.push({ type: 'tierUp', tier: link.tier as 1 | 2 | 3 });
  }
  while (link.tier > target) {
    link.tier = (link.tier - 1) as Tier;
    events.push({ type: 'tierDown', tier: link.tier as 0 | 1 | 2 });
  }
  return events;
}

/**
 * Adds `amount` depth (negative takes it away), clamped to 0..max (0..cap during
 * a pull-away). Returns the tier events it caused. Callers outside step() (the
 * debug panel) must pass those on to render, UI and audio themselves.
 */
export function addDepth(s: GameState, amount: number, c: Content): GameEvent[] {
  if (Number.isFinite(amount)) s.link.depth += amount;
  return settleTier(s, c);
}

/**
 * Advances the link by `dt` seconds. Mutates `s`.
 * - During a pull-away depth is held at or below `pullAway.cap` and sinks
 *   `pullAway.sinkPerSec`; `pullAwayEnd` is emitted on the step the timer runs
 *   out, and the cap is lifted. If it runs out part-way through a step, the
 *   rest of the step counts as normal time.
 * - Otherwise, between waves (encounter 'intro' or 'cleared') depth eases
 *   toward `baseline` at `settleTowardBaselinePerSec`, from above or below, and
 *   never overshoots it. While fighting there is no passive change at all.
 * - While fighting, a living player regains the tier's `regenPerSec` HP per
 *   second (never above the maximum). Not between waves.
 * - Tier events for any threshold crossed come out here (see addDepth).
 * Only step() calls this, so depth never moves while the sim isn't running
 * (pause, title screen, a tab in the background).
 */
export function updateLink(s: GameState, dt: number, c: Content): GameEvent[] {
  const link = s.link;
  const cfg = c.link;
  let ended = false;
  let freeTime = dt;
  if (link.pullAway > 0) {
    const t = Math.min(dt, link.pullAway);
    link.depth = Math.min(link.depth, ceiling(s, c)) - cfg.pullAway.sinkPerSec * t;
    link.pullAway -= dt;
    if (link.pullAway < EPS) {
      link.pullAway = 0;
      ended = true;
      freeTime = Math.max(0, dt - t);
    } else {
      freeTime = 0;
    }
  }
  const status = s.encounter.status;
  const p = s.player;
  const regen = cfg.tierMods[link.tier].regenPerSec;
  if (status === 'fighting' && regen > 0 && p.hp > 0 && p.hp < p.maxHp) {
    p.hp = Math.min(p.maxHp, p.hp + regen * dt);
  }
  if (freeTime > 0 && (status === 'intro' || status === 'cleared')) {
    const ease = cfg.settleTowardBaselinePerSec * freeTime;
    const base = Math.min(cfg.baseline, cfg.max);
    link.depth = link.depth > base ? Math.max(base, link.depth - ease) : Math.min(base, link.depth + ease);
  }
  const events = settleTier(s, c);
  if (ended) events.push({ type: 'pullAwayEnd' });
  return events;
}

/**
 * Depth gained from what the player did this step: `gain.hit` per arc-cutter or
 * phase-step hit (`gain.finisher` instead for the combo's hit 3), `gain.kill`
 * per kill (`gain.phaseKill` instead for a phase-step kill) and
 * `gain.closeDodge` per close dodge. The relic's counter-strike hits and kills
 * (marked `relic`) give nothing. step() calls it with the step's events, after weapons
 * and enemies. Returns the tier events.
 */
export function depthFromEvents(s: GameState, events: readonly GameEvent[], c: Content): GameEvent[] {
  const g = c.link.gain;
  let total = 0;
  for (const e of events) {
    if ((e.type === 'hit' || e.type === 'enemyDied') && e.relic) continue; // the relic's, not the player's
    if (e.type === 'hit') total += e.finisher ? g.finisher : g.hit;
    else if (e.type === 'enemyDied') total += e.phase ? g.phaseKill : g.kill;
    else if (e.type === 'closeDodge') total += g.closeDodge;
  }
  return total > 0 ? addDepth(s, total, c) : [];
}

/**
 * A jammer at `pos` pulls depth down by `perSec` per second (for `dt` seconds)
 * while the player is within `radius` of it (normally link.json
 * `loss.jammerPerSec`). Never drives depth below 0. Returns the tier events.
 */
export function jamAt(s: GameState, pos: Vec2, radius: number, perSec: number, dt: number, c: Content): GameEvent[] {
  const p = s.player.pos;
  if (Math.hypot(p.x - pos.x, p.z - pos.z) > radius) return [];
  return addDepth(s, -Math.max(0, perSec) * dt, c);
}

/**
 * The ship starts pulling away for `seconds` (normally `link.pullAway.duration`).
 * Returns `pullAwayStart`, or nothing if a pull-away was already running, in
 * which case the timer restarts. Callers outside step() (the debug panel) must
 * pass the returned events on to render, UI and audio themselves. The cap and
 * sinking start on the next updateLink.
 */
export function startPullAway(s: GameState, seconds: number): GameEvent[] {
  const wasRunning = s.link.pullAway > 0;
  s.link.pullAway = Math.max(0, seconds);
  return !wasRunning && s.link.pullAway > 0 ? [{ type: 'pullAwayStart' }] : [];
}
