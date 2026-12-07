import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createAnimator, type AnimInput, type Animator } from '../../src/render/replica/animator';
import { swingStart } from '../../src/render/replica/anim';
import { loadContent } from '../../src/content/index';

// A tiny skeleton (root > pelvis > spine_01 > spine_02 > upperarm_r, pelvis > thigh_l) and stub
// clips with the real clip names and lengths. Each clip turns every bone about x by an angle that
// says which clip it is and how far in: angle = base + 0.1 * time.
const c = loadContent().replica;
const LENGTHS: Record<string, number> = {
  idle: 2.5,
  run_fwd: 0.5,
  run_back: 0.5,
  run_left: 0.5,
  run_right: 0.5,
  swing_1: 0.333,
  swing_2: 0.333,
  swing_3: 0.45,
  dash: 0.15,
  phase_out: 0.1,
  phase_in: 0.3,
  hurt: 0.3,
  death: 1.2,
  spawn: 1.0,
};
const NAMES = Object.keys(LENGTHS);
const BONES = ['root', 'pelvis', 'spine_01', 'spine_02', 'upperarm_r', 'thigh_l'];
const PARENT: Record<string, string> = { pelvis: 'root', spine_01: 'pelvis', spine_02: 'spine_01', upperarm_r: 'spine_02', thigh_l: 'pelvis' };
const X = new THREE.Vector3(1, 0, 0);
const angle = (clip: string, t: number) => NAMES.indexOf(clip) * 0.2 + 0.1 * t;

function stubClip(name: string): THREE.AnimationClip {
  const len = LENGTHS[name];
  const times = [0, len / 2, len];
  const tracks = BONES.map((b) => {
    const values: number[] = [];
    for (const t of times) values.push(...new THREE.Quaternion().setFromAxisAngle(X, angle(name, t)).toArray());
    return new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, values);
  });
  // a constant position track (the bone's own rest position): the animator may drop it
  tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', [0, len], [0, 1, 0, 0, 1, 0]));
  return new THREE.AnimationClip(name, len, tracks);
}

function rig(): { root: THREE.Group; bone: (n: string) => THREE.Bone } {
  const root = new THREE.Group();
  const bones = new Map<string, THREE.Bone>();
  for (const n of BONES) {
    const b = new THREE.Bone();
    b.name = n;
    bones.set(n, b);
  }
  for (const n of BONES) (PARENT[n] ? bones.get(PARENT[n])! : root).add(bones.get(n)!);
  bones.get('pelvis')!.position.set(0, 1, 0);
  return { root, bone: (n) => bones.get(n)! };
}

const make = (): { a: Animator; bone: (n: string) => THREE.Bone } => {
  const r = rig();
  return { a: createAnimator(r.root, NAMES.map(stubClip), c), bone: r.bone };
};
const still: AnimInput = { vel: { x: 0, z: 0 }, facing: { x: 1, z: 0 }, speed: 6, dead: false, dashing: false };
const running: AnimInput = { ...still, vel: { x: 6, z: 0 } };
const run = (a: Animator, seconds: number, p: AnimInput = still, step = 1 / 60) => {
  for (let t = 0; t < seconds - 1e-9; t += step) a.update(Math.min(step, seconds - t), p);
};
/** past the spawn clip, settled into locomotion */
const ready = (p: AnimInput = still) => {
  const m = make();
  run(m.a, 1.6, p);
  return m;
};
const boneAngle = (b: THREE.Bone) => 2 * Math.acos(Math.min(1, Math.abs(b.quaternion.w)));

describe('replica animator', () => {
  it('starts in spawn and settles into idle', () => {
    const { a } = make();
    expect(a.current()).toEqual({ upper: 'spawn', lower: 'spawn' });
    run(a, 1.6);
    expect(a.current()).toEqual({ upper: 'idle', lower: 'idle' });
  });

  it('a swing event plays swing_n on the upper body from swingStart while the legs keep running', () => {
    const { a } = ready(running);
    expect(a.current()).toEqual({ upper: 'run_fwd', lower: 'run_fwd' });
    a.onEvent({ type: 'swing', step: 1 }, 1);
    a.update(0.01, running);
    expect(a.current()).toEqual({ upper: 'swing_1', lower: 'run_fwd' });
    const s = a.inspect();
    expect(s['swing_1:upper'].time).toBeCloseTo(swingStart(c.hitTime[0], c.swingLead) + 0.01, 5);
    expect(s['swing_1:lower']?.weight ?? 0).toBe(0);
    run(a, c.fade.swing + 0.01, running);
    expect(a.inspect()['swing_1:upper'].weight).toBeCloseTo(1, 5);
    expect(a.inspect()['run_fwd:lower'].weight).toBeCloseTo(1, 3);
  });

  it('a second swing 0.09 s later cross-fades to swing_2', () => {
    const { a } = ready();
    a.onEvent({ type: 'swing', step: 1 }, 1);
    run(a, 0.09);
    a.onEvent({ type: 'swing', step: 2 }, 1);
    a.update(0.02, still);
    expect(a.current().upper).toBe('swing_2');
    const s = a.inspect();
    expect(s['swing_2:upper'].time).toBeCloseTo(swingStart(c.hitTime[1], c.swingLead) + 0.02, 5);
    expect(s['swing_1:upper'].weight).toBeGreaterThan(0);
    expect(s['swing_1:upper'].weight).toBeLessThan(1);
    expect(s['swing_2:upper'].weight).toBeGreaterThan(0);
    const upper = Object.entries(s).filter(([k]) => k.endsWith(':upper')).reduce((t, [, v]) => t + v.weight, 0);
    expect(upper).toBeCloseTo(1, 5);
    run(a, c.fade.swing);
    expect(a.inspect()['swing_1:upper']?.weight ?? 0).toBe(0);
    expect(a.inspect()['swing_2:upper'].weight).toBeCloseTo(1, 5);
  });

  it('swing timing follows attackSpeed', () => {
    const { a } = ready();
    a.onEvent({ type: 'swing', step: 1 }, 1.25);
    a.update(0.02, still);
    expect(a.inspect()['swing_1:upper'].timeScale).toBeCloseTo(1.25, 6);
    expect(a.inspect()['swing_1:upper'].time).toBeCloseTo(swingStart(c.hitTime[0], c.swingLead) + 0.025, 5);
    // a bad attack speed never freezes or reverses a clip
    a.onEvent({ type: 'swing', step: 2 }, 0);
    expect(a.inspect()['swing_2:upper'].timeScale).toBeGreaterThanOrEqual(0.1);
    a.onEvent({ type: 'swing', step: 1 }, NaN);
    expect(a.inspect()['swing_1:upper'].timeScale).toBe(1);
  });

  it('swing_3 plays full-body from 0', () => {
    const { a } = ready(running);
    a.onEvent({ type: 'swing', step: 3 }, 1);
    a.update(0.02, running);
    expect(a.current()).toEqual({ upper: 'swing_3', lower: 'swing_3' });
    const s = a.inspect();
    expect(s['swing_3:upper'].time).toBeCloseTo(0.02, 5);
    expect(s['swing_3:lower'].time).toBeCloseTo(0.02, 5);
    run(a, 0.6, running);
    expect(a.current()).toEqual({ upper: 'run_fwd', lower: 'run_fwd' });
  });

  it('dash plays on the full body, then returns to locomotion', () => {
    const { a } = ready(running);
    a.onEvent({ type: 'dash' }, 1);
    a.update(0.02, { ...running, dashing: true });
    expect(a.current()).toEqual({ upper: 'dash', lower: 'dash' });
    run(a, 0.2, { ...running, dashing: true });
    // the rules' dash is still on: hold the dash's last pose
    expect(a.current()).toEqual({ upper: 'dash', lower: 'dash' });
    run(a, 0.3, running);
    expect(a.current()).toEqual({ upper: 'run_fwd', lower: 'run_fwd' });
    expect(a.inspect()['dash:lower']?.weight ?? 0).toBe(0);
  });

  it('phase plays phase_out then phase_in', () => {
    const { a } = ready();
    a.onEvent({ type: 'phase', from: { x: 0, z: 0 }, to: { x: 5, z: 0 } }, 1);
    a.update(0.02, still);
    expect(a.current()).toEqual({ upper: 'phase_out', lower: 'phase_out' });
    run(a, 0.1);
    expect(a.current()).toEqual({ upper: 'phase_in', lower: 'phase_in' });
    run(a, 0.5);
    expect(a.current()).toEqual({ upper: 'idle', lower: 'idle' });
  });

  it('death holds the last frame of death; reset() returns to spawn', () => {
    const { a, bone } = ready();
    a.onEvent({ type: 'defeat' }, 1);
    run(a, 2, { ...still, dead: true });
    expect(a.current()).toEqual({ upper: 'death', lower: 'death' });
    expect(boneAngle(bone('thigh_l'))).toBeCloseTo(angle('death', LENGTHS.death), 4);
    expect(boneAngle(bone('upperarm_r'))).toBeCloseTo(angle('death', LENGTHS.death), 4);
    // nothing moves a dead replica
    a.onEvent({ type: 'swing', step: 1 }, 1);
    a.onEvent({ type: 'playerHurt', damage: 5 }, 1);
    run(a, 0.5, { ...still, dead: true });
    expect(a.current()).toEqual({ upper: 'death', lower: 'death' });
    expect(boneAngle(bone('thigh_l'))).toBeCloseTo(angle('death', LENGTHS.death), 4);
    a.reset();
    // at once, with no death or swing left over
    expect(a.current()).toEqual({ upper: 'spawn', lower: 'spawn' });
    expect(boneAngle(bone('thigh_l'))).toBeCloseTo(angle('spawn', 0), 4);
    const s = a.inspect();
    for (const [k, v] of Object.entries(s)) if (!k.startsWith('spawn')) expect(v.weight, k).toBe(0);
    run(a, 1.6);
    expect(a.current()).toEqual({ upper: 'idle', lower: 'idle' });
  });

  it('victory never replays spawn: the move in flight finishes and the replica stands ready', () => {
    const { a, bone } = ready();
    a.onEvent({ type: 'swing', step: 3 }, 1);
    run(a, 0.1);
    const pose = BONES.map((n) => bone(n).quaternion.clone());
    a.onEvent({ type: 'victory' }, 1);
    // nothing moves on the event itself (the last kill's hit-stop is holding the pose)
    expect(a.current()).toEqual({ upper: 'swing_3', lower: 'swing_3' });
    BONES.forEach((n, i) => expect(bone(n).quaternion.equals(pose[i]), n).toBe(true));
    for (let t = 0; t < 1.2; t += 1 / 60) {
      a.update(1 / 60, still);
      expect(a.current().upper).not.toBe('spawn');
      expect(a.current().lower).not.toBe('spawn');
    }
    expect(a.current()).toEqual({ upper: 'idle', lower: 'idle' });
  });

  it('a swing started during phase_out is not wiped by phase_in', () => {
    const { a } = ready();
    a.onEvent({ type: 'phase', from: { x: 0, z: 0 }, to: { x: 5, z: 0 } }, 1);
    run(a, 0.03);
    a.onEvent({ type: 'swing', step: 1 }, 1);
    a.update(0.01, still);
    expect(a.current()).toEqual({ upper: 'swing_1', lower: 'phase_out' });
    // phase_out ends: the legs land (phase_in), the arms keep cutting
    run(a, 0.1);
    expect(a.current()).toEqual({ upper: 'swing_1', lower: 'phase_in' });
    expect(a.inspect()['phase_in:upper']?.weight ?? 0).toBe(0);
    run(a, 0.8);
    expect(a.current()).toEqual({ upper: 'idle', lower: 'idle' });
  });

  it('a finisher started during phase_out takes the whole body: no phase_in follows', () => {
    const { a } = ready();
    a.onEvent({ type: 'phase', from: { x: 0, z: 0 }, to: { x: 5, z: 0 } }, 1);
    run(a, 0.03);
    a.onEvent({ type: 'swing', step: 3 }, 1);
    for (let t = 0; t < 0.4; t += 1 / 60) {
      a.update(1 / 60, still);
      expect(a.current()).toEqual({ upper: 'swing_3', lower: 'swing_3' });
    }
  });

  it('a swing during a dash: swings 1 and 2 on the arms over the dash, the finisher on the whole body', () => {
    const dashing: AnimInput = { ...running, dashing: true };
    const { a } = ready(running);
    a.onEvent({ type: 'dash' }, 1);
    run(a, 0.05, dashing);
    a.onEvent({ type: 'swing', step: 1 }, 1);
    a.update(0.01, dashing);
    expect(a.current()).toEqual({ upper: 'swing_1', lower: 'dash' });
    // the dash ends under the swing: the legs go back to running, the swing plays out
    run(a, 0.2, running);
    expect(a.current()).toEqual({ upper: 'swing_1', lower: 'run_fwd' });
    run(a, 0.5, running);
    expect(a.current()).toEqual({ upper: 'run_fwd', lower: 'run_fwd' });

    a.onEvent({ type: 'dash' }, 1);
    run(a, 0.05, dashing);
    a.onEvent({ type: 'swing', step: 3 }, 1);
    a.update(0.01, dashing);
    expect(a.current()).toEqual({ upper: 'swing_3', lower: 'swing_3' });
  });

  it('reset() in the middle of a cross-fade leaves only spawn, at full weight', () => {
    const { a, bone } = ready(running);
    a.onEvent({ type: 'swing', step: 1 }, 1);
    run(a, 0.02, running);
    a.onEvent({ type: 'swing', step: 3 }, 1);
    run(a, 0.02, running);
    a.reset();
    expect(a.current()).toEqual({ upper: 'spawn', lower: 'spawn' });
    for (const [k, v] of Object.entries(a.inspect())) expect(v.weight, k).toBe(k.startsWith('spawn') ? 1 : 0);
    for (const n of BONES) expect(boneAngle(bone(n)), n).toBeCloseTo(angle('spawn', 0), 4);
  });

  it('a hurt or a relic guard never shows over a swing; it does once the swing is over', () => {
    const { a } = ready();
    a.onEvent({ type: 'swing', step: 1 }, 1);
    a.update(0.02, still);
    a.onEvent({ type: 'playerHurt', damage: 5 }, 1);
    a.onEvent({ type: 'relicGuard', pos: { x: 0, z: 0 }, from: { x: 1, z: 0 } }, 1);
    a.update(0.02, still);
    expect(a.current()).toEqual({ upper: 'swing_1', lower: 'idle' });
    expect(a.inspect()['hurt:upper']?.weight ?? 0).toBe(0);
    run(a, 0.8);
    a.onEvent({ type: 'playerHurt', damage: 5 }, 1);
    a.update(0.02, still);
    expect(a.current()).toEqual({ upper: 'hurt', lower: 'hurt' });
  });

  it('during a hit-stop a swing still reaches its hit frame, and waits there', () => {
    const { a, bone } = ready(running);
    a.onEvent({ type: 'swing', step: 1 }, 1);
    const before = a.inspect();
    a.strike(0.02);
    expect(a.inspect()['swing_1:upper'].time).toBeCloseTo(swingStart(c.hitTime[0], c.swingLead) + 0.02, 5);
    expect(a.inspect()['swing_1:upper'].weight).toBeGreaterThan(0);
    for (let i = 0; i < 6; i++) a.strike(0.02);
    const s = a.inspect();
    // on the hit frame, fully shown, and no further
    expect(s['swing_1:upper'].time).toBeCloseTo(c.hitTime[0], 5);
    expect(s['swing_1:upper'].weight).toBeCloseTo(1, 5);
    expect(boneAngle(bone('upperarm_r'))).toBeCloseTo(angle('swing_1', c.hitTime[0]), 4);
    // the rest of the body holds its frozen pose: the run clips have not moved on
    expect(s['run_fwd:lower'].time).toBe(before['run_fwd:lower'].time);
    expect(s['run_fwd:lower'].weight).toBeCloseTo(1, 3);
    // after the hit-stop the swing carries on from the hit frame
    a.update(0.01, running);
    expect(a.inspect()['swing_1:upper'].time).toBeCloseTo(c.hitTime[0] + 0.01, 5);
  });

  it('a hit-stop moves the finisher to its hit frame too, at the attack speed', () => {
    const { a } = ready();
    a.onEvent({ type: 'swing', step: 3 }, 1.25);
    a.strike(0.04);
    expect(a.inspect()['swing_3:upper'].time).toBeCloseTo(0.05, 5);
    expect(a.inspect()['swing_3:lower'].time).toBeCloseTo(0.05, 5);
    for (let i = 0; i < 5; i++) a.strike(0.04);
    expect(a.inspect()['swing_3:upper'].time).toBeCloseTo(c.hitTime[2], 5);
    expect(a.inspect()['swing_3:lower'].time).toBeCloseTo(c.hitTime[2], 5);
  });

  it('a hit-stop moves nothing else: no swing, a swing past its hit frame, a dash', () => {
    const { a, bone } = ready();
    const pose = () => BONES.map((n) => bone(n).quaternion.clone());
    const same = (p: THREE.Quaternion[]) => BONES.forEach((n, i) => expect(bone(n).quaternion.equals(p[i]), n).toBe(true));
    let p = pose();
    a.strike(0.05);
    same(p);
    a.onEvent({ type: 'swing', step: 2 }, 1);
    run(a, 0.1);
    p = pose();
    a.strike(0.05);
    same(p);
    run(a, 0.8);
    a.onEvent({ type: 'dash' }, 1);
    a.update(0.02, { ...still, dashing: true });
    p = pose();
    a.strike(0.05);
    same(p);
    // zero, negative and NaN steps are ignored
    a.onEvent({ type: 'swing', step: 1 }, 1);
    const t = a.inspect()['swing_1:upper'].time;
    a.strike(0);
    a.strike(-1);
    a.strike(NaN);
    expect(a.inspect()['swing_1:upper'].time).toBe(t);
  });

  it('names() hands back the same list every time (the debug panel asks every frame)', () => {
    const { a } = make();
    expect(a.names()).toBe(a.names());
    expect([...a.names()].sort()).toEqual([...NAMES].sort());
  });

  it('dying from the rule state alone plays death too', () => {
    const { a } = ready();
    run(a, 1.5, { ...still, dead: true });
    expect(a.current()).toEqual({ upper: 'death', lower: 'death' });
  });

  it('update(0) changes nothing', () => {
    const { a, bone } = ready(running);
    a.onEvent({ type: 'swing', step: 1 }, 1);
    a.update(0.03, running);
    const pose = BONES.map((n) => bone(n).quaternion.clone());
    const before = JSON.stringify(a.inspect());
    a.update(0, running);
    a.update(NaN, running);
    expect(JSON.stringify(a.inspect())).toBe(before);
    BONES.forEach((n, i) => expect(bone(n).quaternion.equals(pose[i]), n).toBe(true));
  });

  it('update(0.5) advances 0.1 s at most', () => {
    const { a } = make();
    a.update(0.5, still);
    expect(a.inspect()['spawn:lower'].time).toBeCloseTo(0.1, 6);
  });

  it('a NaN velocity or speed counts as standing still', () => {
    const { a } = ready();
    run(a, 0.5, { ...still, vel: { x: NaN, z: 1 } });
    expect(a.current().lower).toBe('idle');
    run(a, 0.5, { ...running, speed: NaN });
    expect(a.current().lower).toBe('idle');
  });

  it('moving to the left or right of the facing plays run_left or run_right', () => {
    // facing +x, the character's right is +z (anim.ts)
    const { a } = ready({ ...still, vel: { x: 0, z: 6 } });
    expect(a.current().lower).toBe('run_right');
    run(a, 0.6, { ...still, vel: { x: 0, z: -6 } });
    expect(a.current().lower).toBe('run_left');
  });

  it('moving during spawn hands the legs to the run clips within fade.move', () => {
    const { a } = make();
    a.update(0.05, still);
    expect(a.current()).toEqual({ upper: 'spawn', lower: 'spawn' });
    // the player moves straight away: spawn steps aside on both halves, no slumped glide
    run(a, c.fade.move + 0.02, running);
    expect(a.current()).toEqual({ upper: 'run_fwd', lower: 'run_fwd' });
    const s = a.inspect();
    expect(s['spawn:lower']?.weight ?? 0).toBe(0);
    expect(s['spawn:upper']?.weight ?? 0).toBe(0);
    // the legs are all locomotion now, run_fwd leading (idle eases out as it does from a standstill)
    const loco = ['idle', 'run_fwd', 'run_back', 'run_left', 'run_right'].reduce((t, n) => t + s[`${n}:lower`].weight, 0);
    expect(loco).toBeCloseTo(1, 5);
    expect(s['run_fwd:lower'].weight).toBeGreaterThan(s['idle:lower'].weight);
  });

  it('standing still during spawn lets it play out', () => {
    const { a } = make();
    run(a, 0.5, still);
    expect(a.current()).toEqual({ upper: 'spawn', lower: 'spawn' });
    expect(a.inspect()['spawn:lower'].weight).toBeCloseTo(1, 5);
  });

  it('a hurt while running plays on the upper body only, so the legs keep running', () => {
    const { a } = ready(running);
    a.onEvent({ type: 'playerHurt', damage: 5 }, 1);
    run(a, c.fade.hurt + 0.01, running);
    expect(a.current()).toEqual({ upper: 'hurt', lower: 'run_fwd' });
    expect(a.inspect()['hurt:lower']?.weight ?? 0).toBe(0);
    expect(a.inspect()['run_fwd:lower'].weight).toBeCloseTo(1, 3);
  });

  it('play(name) plays any clip on the full body (debug)', () => {
    const { a } = ready();
    a.play('hurt');
    a.update(0.02, still);
    expect(a.current()).toEqual({ upper: 'hurt', lower: 'hurt' });
    a.play('no_such_clip');
    expect(a.current()).toEqual({ upper: 'hurt', lower: 'hurt' });
  });
});
