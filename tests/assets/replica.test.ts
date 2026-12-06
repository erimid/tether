import { describe, it, expect } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { readGlbJson, triangleCount, type GltfJson } from './glb';

// The replica model is built by tools/replica/build.py (Blender) and committed, so CI needs no Blender.
// These checks pin the contract the game relies on: skeleton, part names, materials, size.
const FILE = fileURLToPath(new URL('../../public/models/replica.glb', import.meta.url));

const SIDES = ['l', 'r'];
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const BONES = [
  'root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head',
  ...SIDES.flatMap((s) => [
    `clavicle_${s}`, `upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`,
    `thigh_${s}`, `calf_${s}`, `foot_${s}`, `ball_${s}`,
    ...FINGERS.flatMap((f) => [1, 2, 3].map((k) => `${f}_0${k}_${s}`)),
  ]),
];
const PARTS = ['body', 'undersuit', 'shell', 'hair', 'brows', 'helmet', 'visor', 'arc_cutter', 'arc_edge'];
const SKINNED = ['body', 'undersuit', 'shell'];
const MATERIALS = ['plate', 'accent', 'mech', 'rod', 'undersuit', 'visor', 'light', 'relic', 'blade'];

function load(): GltfJson {
  return readGlbJson(FILE);
}
function nodeIndex(json: GltfJson, name: string): number {
  return (json.nodes ?? []).findIndex((n) => n.name === name);
}
/** World matrix of every node in the rest pose, from the node hierarchy. */
function worldMatrices(json: GltfJson): THREE.Matrix4[] {
  const nodes = json.nodes ?? [];
  const parent = new Map<number, number>();
  nodes.forEach((n, i) => (n.children ?? []).forEach((c) => parent.set(c, i)));
  const local = nodes.map((n) =>
    new THREE.Matrix4().compose(
      new THREE.Vector3(...(n.translation ?? [0, 0, 0])),
      new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])),
      new THREE.Vector3(...(n.scale ?? [1, 1, 1])),
    ),
  );
  const world: THREE.Matrix4[] = [];
  const resolve = (i: number): THREE.Matrix4 => {
    if (!world[i]) {
      const p = parent.get(i);
      world[i] = p === undefined ? local[i].clone() : resolve(p).clone().multiply(local[i]);
    }
    return world[i];
  };
  nodes.forEach((_, i) => resolve(i));
  return world;
}
function meshNodes(json: GltfJson, prefix: string) {
  return (json.nodes ?? []).filter((n) => n.mesh !== undefined && (n.name ?? '').startsWith(prefix));
}

describe('replica.glb', () => {
  it('replica.glb exists and is at most 4 MB', () => {
    expect(existsSync(FILE)).toBe(true);
    expect(statSync(FILE).size).toBeLessThanOrEqual(4 * 1024 * 1024);
  });

  it('has the Quaternius skeleton', () => {
    const json = load();
    expect(json.skins?.length).toBe(1);
    const joints = new Set(json.skins![0].joints.map((i) => json.nodes![i].name));
    for (const b of BONES) expect(joints, `bone ${b}`).toContain(b);
    expect(nodeIndex(json, 'Armature')).toBeGreaterThanOrEqual(0);
  });

  it('has every named part', () => {
    const json = load();
    for (const p of PARTS) {
      const i = nodeIndex(json, p);
      expect(i, `node ${p}`).toBeGreaterThanOrEqual(0);
      expect(json.nodes![i].mesh, `node ${p} has a mesh`).toBeDefined();
    }
    for (const p of SKINNED) expect(json.nodes![nodeIndex(json, p)].skin, `${p} is skinned`).toBeDefined();
    expect(meshNodes(json, 'light_').length).toBeGreaterThanOrEqual(1);
    expect(meshNodes(json, 'relic_').length).toBeGreaterThanOrEqual(1);
  });

  it('has every named material, and lights and relic parts use their own', () => {
    const json = load();
    const names = (json.materials ?? []).map((m) => m.name);
    for (const m of MATERIALS) expect(names, `material ${m}`).toContain(m);
    const matsOf = (prefix: string) =>
      new Set(meshNodes(json, prefix).flatMap((n) => json.meshes![n.mesh!].primitives.map((p) => names[p.material!])));
    expect([...matsOf('light_')]).toEqual(['light']);
    expect([...matsOf('relic_')]).toEqual(['relic']);
  });

  it('stays within 40000 triangles', () => {
    const tris = triangleCount(load());
    expect(tris).toBeGreaterThan(5000);
    expect(tris).toBeLessThanOrEqual(40000);
  });

  it('arc_cutter is a child of hand_r', () => {
    const json = load();
    const hand = json.nodes![nodeIndex(json, 'hand_r')];
    expect(hand.children ?? []).toContain(nodeIndex(json, 'arc_cutter'));
    const cutter = json.nodes![nodeIndex(json, 'arc_cutter')];
    expect(cutter.children ?? []).toContain(nodeIndex(json, 'arc_edge'));
  });

  it('arc_cutter is about half a metre long', () => {
    const json = load();
    const prims = ['arc_cutter', 'arc_edge'].flatMap((n) => json.meshes![json.nodes![nodeIndex(json, n)].mesh!].primitives);
    const acc = prims.map((p) => json.accessors![p.attributes.POSITION]);
    // the cutter's own up axis runs from the grip to the blade tip
    const length = Math.max(...acc.map((a) => a.max![1])) - Math.min(...acc.map((a) => a.min![1]));
    expect(length).toBeGreaterThan(0.4);
    expect(length).toBeLessThan(0.6);
  });

  it('every piston is a cylinder and a rod on neighbouring bones, each pointing its +Y at the other', () => {
    const json = load();
    const nodes = json.nodes!;
    const world = worldMatrices(json);
    const parentOf = (i: number) => nodes.findIndex((n) => (n.children ?? []).includes(i));
    const cyls = nodes.map((n, i) => ({ n, i })).filter(({ n }) => /^piston_.*_cyl$/.test(n.name ?? ''));
    expect(cyls.length).toBeGreaterThanOrEqual(12);
    for (const { n, i } of cyls) {
      const j = nodeIndex(json, n.name!.replace(/_cyl$/, '_rod'));
      expect(j, `${n.name} has a rod`).toBeGreaterThanOrEqual(0);
      expect(parentOf(i), `${n.name} and its rod ride different bones`).not.toBe(parentOf(j));
      // neighbouring: one bone is the other's parent, so the pair spans exactly one joint
      const [bi, bj] = [parentOf(i), parentOf(j)];
      expect(parentOf(bi) === bj || parentOf(bj) === bi, `${n.name} and its rod ride neighbouring bones`).toBe(true);
      // the halves start apart: a piston of no length could not aim
      expect(new THREE.Vector3().setFromMatrixPosition(world[i]).distanceTo(new THREE.Vector3().setFromMatrixPosition(world[j])), `${n.name} length`).toBeGreaterThan(0.03);
      const a = new THREE.Vector3().setFromMatrixPosition(world[i]);
      const b = new THREE.Vector3().setFromMatrixPosition(world[j]);
      const ab = b.clone().sub(a).normalize();
      const up = (m: THREE.Matrix4) => new THREE.Vector3(0, 1, 0).transformDirection(m);
      expect(up(world[i]).dot(ab), `${n.name} aims at its rod`).toBeGreaterThan(0.999);
      expect(up(world[j]).dot(ab), `${n.name}'s rod aims back`).toBeLessThan(-0.999);
    }
  });

  it('needs no extra decoder: no Draco, and textures are WebP or JPEG', () => {
    const json = load();
    expect(json.extensionsUsed ?? []).not.toContain('KHR_draco_mesh_compression');
    for (const img of json.images ?? []) expect(['image/webp', 'image/jpeg']).toContain(img.mimeType);
  });
});
