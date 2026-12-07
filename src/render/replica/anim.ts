// Which of the replica's clips play, how strongly and how fast. Pure functions:
// no scene, no mixer; the animator (src/render/replica) feeds them the rule state.
//
// Floor frame (src/rules/types.ts): x across the screen, z down it, seen from
// above with y up. A character facing f = (x, z) has its right hand toward
// (-f.z, f.x): facing +x, its right is +z; facing up the screen (-z), it is +x.
import { AnimationClip, PropertyBinding, type KeyframeTrack } from 'three';
import type { Vec2 } from '../../rules/types';

export interface RunWeights {
  idle: number;
  fwd: number;
  back: number;
  left: number;
  right: number;
}

/** Below this share of the run speed the replica counts as standing still. */
const IDLE_SHARE = 0.05;
const RATE_MIN = 0.6;
const RATE_MAX = 1.8;

/**
 * Blend weights for the idle and four run clips (they sum to 1). The movement
 * direction is measured in the facing's own frame and shared between the two
 * nearest of fwd / right / back / left, linearly by angle.
 */
export function runWeights(vel: Vec2, facing: Vec2, speed: number, out?: RunWeights): RunWeights {
  // `out`: filled in and handed back, so a caller running every frame allocates nothing
  const w: RunWeights = out ?? { idle: 0, fwd: 0, back: 0, left: 0, right: 0 };
  w.idle = w.fwd = w.back = w.left = w.right = 0;
  const v = Math.hypot(vel.x, vel.z);
  if (v < IDLE_SHARE * speed || v === 0) {
    w.idle = 1;
    return w;
  }
  const fl = Math.hypot(facing.x, facing.z);
  const fx = fl > 0 ? facing.x / fl : 1;
  const fz = fl > 0 ? facing.z / fl : 0;
  const along = (vel.x * fx + vel.z * fz) / v; // toward the facing
  const side = (vel.x * -fz + vel.z * fx) / v; // toward the right hand
  // angle from fwd, turning toward the right: 0 fwd, 1 right, 2 back, 3 left (quarter turns)
  let q = Math.atan2(side, along) / (Math.PI / 2);
  if (q < 0) q += 4;
  const order: (keyof RunWeights)[] = ['fwd', 'right', 'back', 'left'];
  const i = Math.floor(q) % 4;
  const t = q - Math.floor(q);
  w[order[i]] += 1 - t;
  w[order[(i + 1) % 4]] += t;
  return w;
}

/** Playback rate for the run clips so the feet keep pace with the ground speed. */
export function locomotionRate(speedNow: number, runSpeed: number): number {
  if (!(runSpeed > 0)) return 1;
  return Math.min(RATE_MAX, Math.max(RATE_MIN, speedNow / runSpeed));
}

/** Clip time to start a swing from, so its hit frame shows `lead` seconds after the rules' swing. */
export function swingStart(hitTime: number, lead: number): number {
  return Math.max(0, hitTime - lead);
}

/** Playback rate for a swing clip: it speeds up with the weapon's attack speed. */
export function swingRate(attackSpeed: number): number {
  return attackSpeed;
}

/** `root` and every bone below it. Empty if no bone is called `root`. */
export function upperBodyBones(root: string, bones: { name: string; parent: string | null }[]): Set<string> {
  const children = new Map<string, string[]>();
  for (const b of bones) {
    if (b.parent === null) continue;
    const list = children.get(b.parent);
    if (list) list.push(b.name);
    else children.set(b.parent, [b.name]);
  }
  const out = new Set<string>();
  if (!bones.some((b) => b.name === root)) return out;
  const todo = [root];
  while (todo.length > 0) {
    const name = todo.pop() as string;
    if (out.has(name)) continue;
    out.add(name);
    todo.push(...(children.get(name) ?? []));
  }
  return out;
}

/**
 * Splits `clip` in two by bone: tracks on bones in `upper` go to the upper
 * half, every other track (the root, pelvis and legs) to the lower half. Both
 * halves keep the clip's duration; the tracks are copies.
 */
export function splitClip(clip: AnimationClip, upper: Set<string>): { upper: AnimationClip; lower: AnimationClip } {
  const up: KeyframeTrack[] = [];
  const low: KeyframeTrack[] = [];
  for (const track of clip.tracks) {
    const { nodeName } = PropertyBinding.parseTrackName(track.name);
    (upper.has(nodeName) ? up : low).push(track.clone());
  }
  return {
    upper: new AnimationClip(`${clip.name}:upper`, clip.duration, up, clip.blendMode),
    lower: new AnimationClip(`${clip.name}:lower`, clip.duration, low, clip.blendMode),
  };
}
