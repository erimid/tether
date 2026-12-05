// The link meter: regen, spending, jamming, the ship pulling away, and the
// low-link penalties that input (Task 7) and rendering (Task 8) read.
import { loadContent } from '../content/index';
import type { Content, GameEvent, GameState, Vec2 } from './types';

/** Floating-point leftovers below this count as zero (timers, meter). */
const EPS = 1e-9;

/**
 * Advances the link by `dt` seconds. Mutates `s`.
 * - During a pull-away the link drains at `pullAway.drainPerSec` and regen is paused;
 *   `pullAwayEnd` is emitted on the step the timer runs out. If the timer runs out
 *   part-way through a step, the rest of that step regenerates normally.
 * - Otherwise it regenerates at `regen` up to `max`.
 * - `linkLow` is emitted once when the value drops below `low.threshold`, and
 *   `linkRestored` once when it climbs back to `low.restoreAt` (hysteresis, so it
 *   doesn't flicker). Drops caused by jamAt or trySpendLink between steps are
 *   picked up here on the next step.
 */
export function updateLink(s: GameState, dt: number, c: Content): GameEvent[] {
  const events: GameEvent[] = [];
  const link = s.link;
  const cfg = c.link;

  let regenTime = dt;
  if (link.pullAway > 0) {
    const t = Math.min(dt, link.pullAway);
    link.value -= cfg.pullAway.drainPerSec * t;
    link.pullAway -= dt;
    regenTime = Math.max(0, dt - t);
    if (link.pullAway < EPS) {
      link.pullAway = 0;
      events.push({ type: 'pullAwayEnd' });
    } else {
      regenTime = 0;
    }
  }
  link.value += cfg.regen * regenTime;
  link.value = clampValue(link.value, link.max);

  if (!link.low && link.value < cfg.low.threshold) {
    link.low = true;
    events.push({ type: 'linkLow' });
  } else if (link.low && link.value >= cfg.low.restoreAt) {
    link.low = false;
    events.push({ type: 'linkRestored' });
  }
  return events;
}

function clampValue(v: number, max: number): number {
  if (v < EPS) return 0;
  return Math.min(v, max);
}

/**
 * Spends `amount` link if there is enough. Returns false, and changes nothing,
 * when there isn't. Never drives the link negative.
 */
export function trySpendLink(s: GameState, amount: number): boolean {
  if (amount < 0 || s.link.value + EPS < amount) return false;
  s.link.value = clampValue(s.link.value - amount, s.link.max);
  return true;
}

/**
 * A jammer at `pos` drains `perSec` link per second (for `dt` seconds) while the
 * player is within `radius` of it. Never drives the link below 0.
 */
export function jamAt(s: GameState, pos: Vec2, radius: number, perSec: number, dt: number): void {
  const p = s.player.pos;
  if (Math.hypot(p.x - pos.x, p.z - pos.z) > radius) return;
  s.link.value = clampValue(s.link.value - Math.max(0, perSec) * dt, s.link.max);
}

/**
 * The ship starts pulling away for `seconds` (normally `link.pullAway.duration`).
 * Returns `pullAwayStart`, or nothing if a pull-away was already running, in
 * which case the timer restarts. Callers outside step() (the debug panel) must
 * pass the returned events on to render, UI and audio themselves.
 */
export function startPullAway(s: GameState, seconds: number): GameEvent[] {
  const wasRunning = s.link.pullAway > 0;
  s.link.pullAway = Math.max(0, seconds);
  return !wasRunning && s.link.pullAway > 0 ? [{ type: 'pullAwayStart' }] : [];
}

export interface ControlModifiers {
  /** extra seconds of input lag */
  inputLag: number;
  /** added to the move input (move-input units, so 0.15 is 15% of full speed) */
  drift: Vec2;
  /** phase step and other specials are unavailable */
  specialsLocked: boolean;
  /** 0-1 visual fuzz for rendering */
  fuzz: number;
}

let defaultContent: Content | undefined;

/**
 * The low-link penalties in force right now, for input and rendering. No
 * penalties unless `s.link.low`. When low, specials are locked in every mode, plus:
 * - drift: `penalties.drift.inputLag` of input lag and a slow wobble of up to
 *   `penalties.drift.wobble`, driven only by `s.time` (deterministic);
 * - lockSpecials: nothing else;
 * - fuzz: fuzz from 0 to 1, growing as the link falls from `low.restoreAt` to 0.
 * `c` defaults to the shipped content.
 */
export function controlModifiers(s: GameState, c: Content = (defaultContent ??= loadContent())): ControlModifiers {
  const none: ControlModifiers = { inputLag: 0, drift: { x: 0, z: 0 }, specialsLocked: false, fuzz: 0 };
  if (!s.link.low) return none;
  const cfg = c.link;
  switch (s.settings.penalty) {
    case 'drift': {
      const d = cfg.penalties.drift;
      // direction turns slowly; strength swells and fades at an unrelated rate
      const a = 2 * Math.PI * d.wobbleHz * s.time;
      const m = d.wobble * (0.6 + 0.4 * Math.sin(a * 0.618 + 1.3));
      return { ...none, inputLag: d.inputLag, drift: { x: m * Math.cos(a), z: m * Math.sin(a) }, specialsLocked: true };
    }
    case 'lockSpecials':
      return { ...none, specialsLocked: true };
    case 'fuzz': {
      const top = cfg.low.restoreAt > 0 ? cfg.low.restoreAt : 1;
      const fuzz = Math.min(1, Math.max(0, 1 - s.link.value / top));
      return { ...none, specialsLocked: true, fuzz };
    }
  }
}
