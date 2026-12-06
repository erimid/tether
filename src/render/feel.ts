// The timing and maths behind the combat feel, kept free of three.js and the
// DOM so it can be unit-tested: the visual clock (hit-stop), screen shake, and
// small geometry helpers for the telegraphs.
//
// Hit-stop is VISUAL ONLY. The rules keep stepping at full speed; what stops
// for a few hundredths of a second is this clock, which drives actor animation,
// interpolation and effects.
import type { GameEvent, Vec2 } from '../rules/types';
import type { FxContent } from '../content/index';

/** No single frame moves the visual clock further than this (tab switches, hitches). */
export const MAX_VISUAL_FRAME = 0.05;

export class VisualClock {
  /** seconds of visual time shown so far (never runs during a hit-stop) */
  time = 0;
  /** seconds of hit-stop still to serve */
  stop = 0;

  /** Asks for a freeze of `seconds`. Freezes don't add up: the longer one wins. */
  hitStop(seconds: number): void {
    if (seconds > this.stop) this.stop = seconds;
  }

  get frozen(): boolean {
    return this.stop > 0;
  }

  /**
   * Advances by one display frame of `realDt` seconds and returns how much
   * visual time passed (0 while frozen; the remainder on the frame a freeze
   * ends). `holdAt`: the clock never passes this time (pause, frozen screenshots).
   */
  tick(realDt: number, holdAt = Infinity): number {
    let dt = Math.min(Math.max(realDt, 0), MAX_VISUAL_FRAME);
    if (this.time >= holdAt) return 0; // held: a pending hit-stop waits too
    if (this.stop > 0) {
      const used = Math.min(this.stop, dt);
      this.stop -= used;
      if (this.stop < 1e-9) this.stop = 0;
      dt -= used;
    }
    dt = Math.min(dt, Math.max(0, holdAt - this.time));
    this.time += dt;
    return dt;
  }
}

export interface ShakeTuning {
  /** the furthest the view ever moves, in arena units */
  maxOffset: number;
  /** trauma lost per second */
  decayPerSec: number;
  /** wobbles per second */
  frequency: number;
}

/**
 * Screen shake as "trauma": each knock adds some, capped at 1, and it drains
 * steadily. The offset is maxOffset x trauma squared, so small knocks barely
 * move the view and it can never move further than `maxOffset`.
 */
export class Shake {
  trauma = 0;
  private t = 0;
  constructor(private tuning: ShakeTuning) {}

  add(amount: number): void {
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  update(dt: number): void {
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - this.tuning.decayPerSec * dt);
  }

  /** Offset in the screen plane (x right, y up), arena units. Zero when `enabled` is false. */
  offset(enabled = true): { x: number; y: number } {
    if (!enabled || this.trauma <= 0) return { x: 0, y: 0 };
    const a = this.tuning.maxOffset * this.trauma * this.trauma;
    const w = 2 * Math.PI * this.tuning.frequency * this.t;
    // two unrelated wobbles per axis; each sum stays within -1..1
    const x = 0.6 * Math.sin(w) + 0.4 * Math.sin(w * 1.73 + 1.1);
    const y = 0.6 * Math.sin(w * 1.31 + 2.3) + 0.4 * Math.sin(w * 0.79 + 0.4);
    // scaled so the length never exceeds `a`
    return { x: (a * x) / Math.SQRT2, y: (a * y) / Math.SQRT2 };
  }
}

/**
 * How far a ray from `from` along the unit direction `dir` travels before it
 * leaves the arena floor or meets a pillar. Used to end the shooter's aim line
 * where its bolt would stop.
 */
export function rayLength(from: Vec2, dir: Vec2, arena: { w: number; d: number; pillars: readonly { pos: Vec2; r: number }[] }): number {
  let t = Infinity;
  if (dir.x > 1e-9) t = Math.min(t, (arena.w - from.x) / dir.x);
  else if (dir.x < -1e-9) t = Math.min(t, -from.x / dir.x);
  if (dir.z > 1e-9) t = Math.min(t, (arena.d - from.z) / dir.z);
  else if (dir.z < -1e-9) t = Math.min(t, -from.z / dir.z);
  for (const p of arena.pillars) {
    const ox = from.x - p.pos.x;
    const oz = from.z - p.pos.z;
    const b = ox * dir.x + oz * dir.z;
    const c = ox * ox + oz * oz - p.r * p.r;
    const disc = b * b - c;
    if (disc < 0) continue;
    const hit = -b - Math.sqrt(disc);
    if (hit > 0) t = Math.min(t, hit);
  }
  return Number.isFinite(t) ? Math.max(0, t) : 0;
}

/**
 * Cabin-light flicker while the ship pulls away: 0 = full brightness, up to 1 =
 * the deepest dip. Irregular (three unrelated waves) but never a fast strobe.
 */
export function flickerDip(t: number): number {
  const slow = 0.5 + 0.5 * Math.sin(t * 2.1);
  const burst = Math.sin(t * 9.7) + Math.sin(t * 6.3 + 1.7) + Math.sin(t * 3.9 + 0.6);
  const drop = burst > 1.0 ? 1 : 0;
  return Math.min(1, 0.3 * slow + 0.7 * drop);
}

/** The same dimming with "reduce flashing" on: a steady sag at about the flicker's average, no flicker. */
export const STEADY_DIP = 0.4;
/** The pull-away edge glow with "reduce flashing" on: held at this level instead of pulsing. */
export const STEADY_EDGE = 0.6;

/**
 * What this frame's events ask of the feel layer: how long a hit-stop and how
 * much shake. `carry.heavy` remembers whether the attack now landing is a heavy
 * one (combo hit 3 or a phase step), since `hit` events don't say; pass the same
 * object every frame. Several hits in one frame don't add up: the biggest wins.
 *
 * The relic's counter-strike sends `hit` / `enemyDied` marked `relic`. Those get
 * none of the player's feel (no hit-stop, no hit or kill shake): the relic has a
 * small knock of its own, from `relicGuard` and `relicCounter`.
 * A close dodge holds the WORLD for a blink (`worldHold` seconds: enemies and
 * bolts keep their pose, the replica keeps moving) and sets `dodge`. It is not a
 * hit-stop: freezing the replica mid-dodge reads as input lag.
 */
export function feelFromEvents(
  events: readonly GameEvent[],
  carry: { heavy: boolean },
  fx: Pick<FxContent, 'hitStop' | 'shake' | 'closeDodge' | 'relic'>,
): { hitStop: number; trauma: number; hurt: boolean; dodge: boolean; worldHold: number } {
  let hitStop = 0;
  let trauma = 0;
  let hurt = false;
  let dodge = false;
  let worldHold = 0;
  for (const ev of events) {
    switch (ev.type) {
      case 'swing':
        carry.heavy = ev.step === 3;
        break;
      case 'phase':
        carry.heavy = true;
        break;
      case 'hit':
        if (ev.relic) break;
        hitStop = Math.max(hitStop, carry.heavy ? fx.hitStop.heavy : fx.hitStop.hit);
        trauma = Math.max(trauma, carry.heavy ? fx.shake.heavy : fx.shake.hit);
        break;
      case 'enemyDied':
        if (ev.relic) break;
        hitStop = Math.max(hitStop, fx.hitStop.heavy);
        trauma = Math.max(trauma, fx.shake.kill);
        break;
      case 'playerHurt':
        trauma = Math.max(trauma, fx.shake.hurt);
        hurt = true;
        break;
      case 'relicGuard':
        trauma = Math.max(trauma, fx.relic.guard.shake);
        break;
      case 'relicCounter':
        trauma = Math.max(trauma, fx.relic.counter.shake);
        break;
      case 'closeDodge':
        worldHold = Math.max(worldHold, fx.closeDodge.hold);
        dodge = true;
        break;
    }
  }
  return { hitStop, trauma, hurt, dodge, worldHold };
}
