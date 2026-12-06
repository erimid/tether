import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { findPistons, aimPistons } from '../../src/render/replica/view';

// A piston is two rigid halves: the cylinder rides one bone, the rod the next.
// Each half's origin is its pivot and its own +Y points at its partner (rest pose).
// When the joint bends, each half must turn to face its partner again, or they split.

const Y = new THREE.Vector3(0, 1, 0);

/** A rest quaternion that points local +Y from `from` toward `to` (both in the parent's space). */
const restAim = (from: THREE.Vector3, to: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(Y, to.clone().sub(from).normalize());

function stubChain() {
  const root = new THREE.Group();
  const upper = new THREE.Bone();
  upper.name = 'upper';
  const lower = new THREE.Bone();
  lower.name = 'lower';
  lower.position.set(0, 1, 0); // the joint
  root.add(upper);
  upper.add(lower);
  // pivots: the cylinder sits on the upper bone, the rod on the lower one, both off to one side
  const cylPos = new THREE.Vector3(0.15, 0.5, 0); // upper's space
  const rodPos = new THREE.Vector3(0.15, 0.4, 0); // lower's space
  const rodInUpper = rodPos.clone().add(lower.position);
  const cyl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.05));
  cyl.name = 'piston_knee_l_in_cyl';
  cyl.position.copy(cylPos);
  cyl.quaternion.copy(restAim(cylPos, rodInUpper));
  const rod = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.03));
  rod.name = 'piston_knee_l_in_rod';
  rod.position.copy(rodPos);
  rod.quaternion.copy(restAim(rodPos, cylPos.clone().sub(lower.position)));
  upper.add(cyl);
  lower.add(rod);
  root.updateMatrixWorld(true);
  return { root, lower, cyl, rod };
}

/** How far each half's +Y is off the line between the two pivots, in radians (cyl, rod). */
function misalignment(cyl: THREE.Object3D, rod: THREE.Object3D): [number, number] {
  cyl.updateWorldMatrix(true, false);
  rod.updateWorldMatrix(true, false);
  const a = cyl.getWorldPosition(new THREE.Vector3());
  const b = rod.getWorldPosition(new THREE.Vector3());
  const ab = b.clone().sub(a).normalize();
  const cylY = Y.clone().applyQuaternion(cyl.getWorldQuaternion(new THREE.Quaternion()));
  const rodY = Y.clone().applyQuaternion(rod.getWorldQuaternion(new THREE.Quaternion()));
  return [cylY.angleTo(ab), rodY.angleTo(ab.clone().negate())];
}

describe('piston aiming', () => {
  it('finds each cylinder and rod pair by name', () => {
    const { root } = stubChain();
    const pairs = findPistons(root);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].cyl.name).toBe('piston_knee_l_in_cyl');
    expect(pairs[0].rod.name).toBe('piston_knee_l_in_rod');
  });

  it('a bent joint splits the halves until they are aimed', () => {
    const { root, lower, cyl, rod } = stubChain();
    findPistons(root);
    lower.rotation.z = 1.1;
    root.updateMatrixWorld(true);
    const [c, r] = misalignment(cyl, rod);
    expect(Math.max(c, r)).toBeGreaterThan(0.1);
  });

  it('after aiming, the two halves stay collinear at any bend', () => {
    const { root, lower, cyl, rod } = stubChain();
    const pairs = findPistons(root);
    for (const bend of [0, 0.4, 1.1, -0.8, 2.0]) {
      lower.rotation.set(0.3 * bend, 0.2 * bend, bend);
      aimPistons(root, pairs);
      const [c, r] = misalignment(cyl, rod);
      expect(c).toBeLessThan(1e-4);
      expect(r).toBeLessThan(1e-4);
    }
  });

  it('aiming keeps each pivot where it was and keeps the half on its own bone', () => {
    const { root, lower, cyl, rod } = stubChain();
    const pairs = findPistons(root);
    const cylPos = cyl.position.clone();
    const rodPos = rod.position.clone();
    lower.rotation.z = 0.9;
    aimPistons(root, pairs);
    expect(cyl.position.distanceTo(cylPos)).toBeLessThan(1e-9);
    expect(rod.position.distanceTo(rodPos)).toBeLessThan(1e-9);
    expect(rod.parent).toBe(lower);
  });

  it('at the rest pose aiming changes nothing', () => {
    const { root, cyl, rod } = stubChain();
    const pairs = findPistons(root);
    const q1 = cyl.quaternion.clone();
    const q2 = rod.quaternion.clone();
    aimPistons(root, pairs);
    expect(cyl.quaternion.angleTo(q1)).toBeLessThan(1e-6);
    expect(rod.quaternion.angleTo(q2)).toBeLessThan(1e-6);
  });
});
