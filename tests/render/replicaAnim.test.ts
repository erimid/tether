import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { AnimationClip, NumberKeyframeTrack, QuaternionKeyframeTrack, VectorKeyframeTrack } from 'three';
import {
  locomotionRate,
  runWeights,
  splitClip,
  swingRate,
  swingStart,
  upperBodyBones,
} from '../../src/render/replica/anim';
import { loadContent } from '../../src/content/index';
import { readGlbJson } from '../assets/glb';

// Floor frame (src/rules/types.ts): x across the screen, z down it, seen from above with y up.
// A character facing +x has its right hand toward +z.
const replica = loadContent().replica;
const SPEED = replica.runSpeed;
const FACING = { x: 1, z: 0 };
const sum = (w: object) => (Object.values(w) as number[]).reduce((a, b) => a + b, 0);

/** Every bone in replica.glb's skin with its parent's name, read from the file. */
function glbBones(): { name: string; parent: string | null }[] {
  const json = readGlbJson(fileURLToPath(new URL('../../public/models/replica.glb', import.meta.url)));
  const nodes = json.nodes ?? [];
  const parent = new Map<number, number>();
  nodes.forEach((n, i) => (n.children ?? []).forEach((c) => parent.set(c, i)));
  const joints = json.skins?.[0]?.joints ?? [];
  return joints.map((j) => {
    const p = parent.get(j);
    return { name: nodes[j].name ?? '', parent: p === undefined ? null : (nodes[p].name ?? null) };
  });
}

describe('replica animation choice', () => {
  it('standing still is all idle', () => {
    expect(runWeights({ x: 0, z: 0 }, FACING, SPEED)).toEqual({ idle: 1, fwd: 0, back: 0, left: 0, right: 0 });
    // a drift under 5% of run speed still counts as standing
    expect(runWeights({ x: 0.04 * SPEED, z: 0 }, FACING, SPEED).idle).toBe(1);
  });

  it('fills and hands back a reused out object, with no stale weights', () => {
    const out = { idle: 0, fwd: 0, back: 0, left: 0, right: 0 };
    expect(runWeights({ x: SPEED, z: 0 }, FACING, SPEED, out)).toBe(out);
    expect(out.fwd).toBeCloseTo(1);
    runWeights({ x: 0, z: 0 }, FACING, SPEED, out);
    expect(out).toEqual({ idle: 1, fwd: 0, back: 0, left: 0, right: 0 });
  });

  it('running toward the aim is all fwd', () => {
    const w = runWeights({ x: SPEED, z: 0 }, FACING, SPEED);
    expect(w.fwd).toBeCloseTo(1);
    expect(w.idle + w.back + w.left + w.right).toBeCloseTo(0);
    // any facing: running along it is fwd
    const f = { x: -Math.SQRT1_2, z: Math.SQRT1_2 };
    expect(runWeights({ x: f.x * SPEED, z: f.z * SPEED }, f, SPEED).fwd).toBeCloseTo(1);
  });

  it('running away from the aim is all back', () => {
    const w = runWeights({ x: -SPEED, z: 0 }, FACING, SPEED);
    expect(w.back).toBeCloseTo(1);
    expect(w.idle + w.fwd + w.left + w.right).toBeCloseTo(0);
  });

  it('running to the right and left of the facing', () => {
    expect(runWeights({ x: 0, z: SPEED }, FACING, SPEED).right).toBeCloseTo(1);
    expect(runWeights({ x: 0, z: -SPEED }, FACING, SPEED).left).toBeCloseTo(1);
    // facing up the screen (-z), the right hand is toward +x
    expect(runWeights({ x: SPEED, z: 0 }, { x: 0, z: -1 }, SPEED).right).toBeCloseTo(1);
  });

  it('running at 45 degrees blends fwd and right equally', () => {
    const w = runWeights({ x: SPEED * Math.SQRT1_2, z: SPEED * Math.SQRT1_2 }, FACING, SPEED);
    expect(w.fwd).toBeCloseTo(0.5);
    expect(w.right).toBeCloseTo(0.5);
    expect(w.idle + w.back + w.left).toBeCloseTo(0);
  });

  it('weights always sum to 1', () => {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const w = runWeights({ x: Math.cos(a) * SPEED, z: Math.sin(a) * SPEED }, { x: 0.6, z: -0.8 }, SPEED);
      expect(sum(w), `direction ${i}`).toBeCloseTo(1);
      for (const v of Object.values(w)) expect(v).toBeGreaterThanOrEqual(0);
      // only the two nearest directions take part
      expect(Object.values(w).filter((v) => v > 1e-9).length).toBeLessThanOrEqual(2);
    }
  });

  it('locomotionRate at runSpeed is 1 and clamps at both ends', () => {
    expect(locomotionRate(SPEED, SPEED)).toBe(1);
    expect(locomotionRate(SPEED * 1.5, SPEED)).toBeCloseTo(1.5);
    expect(locomotionRate(0, SPEED)).toBe(0.6);
    expect(locomotionRate(SPEED * 0.1, SPEED)).toBe(0.6);
    expect(locomotionRate(SPEED * 10, SPEED)).toBe(1.8);
  });

  it('swingStart never goes below 0', () => {
    expect(swingStart(0.12, 0.04)).toBeCloseTo(0.08);
    expect(swingStart(0.02, 0.04)).toBe(0);
    expect(swingStart(0, 0.04)).toBe(0);
  });

  it('swingRate is the attack speed', () => {
    expect(swingRate(1)).toBe(1);
    expect(swingRate(1.25)).toBe(1.25);
  });

  it('upperBodyBones from spine_02 includes Head and hand_r but not pelvis or thigh_l', () => {
    const bones = glbBones();
    const upper = upperBodyBones(replica.upperBodyRoot, bones);
    const all = bones.map((b) => b.name);
    expect(replica.upperBodyRoot).toBe('spine_02');
    for (const b of ['spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'hand_r']) expect(upper, b).toContain(b);
    for (const b of ['root', 'pelvis', 'spine_01', 'thigh_l', 'calf_r', 'foot_l']) {
      expect(all, b).toContain(b);
      expect(upper.has(b), b).toBe(false);
    }
  });

  it('upperBodyBones on a hand-written chain', () => {
    const bones = [
      { name: 'root', parent: null },
      { name: 'pelvis', parent: 'root' },
      { name: 'spine_01', parent: 'pelvis' },
      { name: 'spine_02', parent: 'spine_01' },
      { name: 'Head', parent: 'spine_02' },
      { name: 'hand_r', parent: 'Head' },
      { name: 'thigh_l', parent: 'pelvis' },
    ];
    expect([...upperBodyBones('spine_02', bones)].sort()).toEqual(['Head', 'hand_r', 'spine_02']);
    expect(upperBodyBones('nope', bones).size).toBe(0);
  });

  it('splitClip puts each track on exactly one side', () => {
    const upper = new Set(['spine_02', 'Head', 'hand_r']);
    const q = [0, 0, 0, 1];
    const tracks = [
      new VectorKeyframeTrack('root.position', [0, 1], [0, 0, 0, 0, 0, 1]),
      new QuaternionKeyframeTrack('root.quaternion', [0, 1], [...q, ...q]),
      new QuaternionKeyframeTrack('pelvis.quaternion', [0, 1], [...q, ...q]),
      new QuaternionKeyframeTrack('thigh_l.quaternion', [0, 1], [...q, ...q]),
      new QuaternionKeyframeTrack('spine_02.quaternion', [0, 1], [...q, ...q]),
      new QuaternionKeyframeTrack('Head.quaternion', [0, 1], [...q, ...q]),
      new VectorKeyframeTrack('hand_r.position', [0, 1], [0, 0, 0, 1, 0, 0]),
      new NumberKeyframeTrack('hand_r.scale[x]', [0, 1], [1, 1]),
    ];
    const clip = new AnimationClip('swing_3', 1.2, tracks);
    const { upper: up, lower } = splitClip(clip, upper);

    const names = (c: AnimationClip) => c.tracks.map((t) => t.name).sort();
    expect(names(up)).toEqual(['Head.quaternion', 'hand_r.position', 'hand_r.scale[x]', 'spine_02.quaternion']);
    expect(names(lower)).toEqual(['pelvis.quaternion', 'root.position', 'root.quaternion', 'thigh_l.quaternion']);
    expect(up.tracks.length + lower.tracks.length).toBe(tracks.length);
    // both halves keep the clip's length so they stay in step
    expect(up.duration).toBe(1.2);
    expect(lower.duration).toBe(1.2);
    // the original clip is untouched
    expect(clip.tracks.length).toBe(tracks.length);
  });
});
