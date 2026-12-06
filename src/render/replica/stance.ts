// The replica's ready stance: the pose the approved concept sheet shows (feet
// apart, arc cutter low in the right hand). replica.glb is built in the rest pose
// (a T-pose) and has no clips yet, so until the animation tasks land this static
// stance is what the game shows. Ported from `pose_ready` in
// tools/replica/build.py, which renders the same stance for the preview pictures.
import * as THREE from 'three';

/** Blender is z-up and the model faces -y there; glTF and three are y-up, facing +z. */
const fromBlender = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y).normalize();

const _wq = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _dir = new THREE.Vector3();

/** Gives `bone` a new world rotation `turn * current`, keeping its head where it is. */
function turnWorld(bone: THREE.Object3D, turn: THREE.Quaternion): void {
  bone.getWorldQuaternion(_wq);
  _wq.premultiply(turn);
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_pq);
    _wq.premultiply(_pq.invert());
  }
  bone.quaternion.copy(_wq);
  bone.updateMatrixWorld(true);
}

/** Points a bone (its +Y runs along it) along a world direction, by the smallest turn. */
function aim(bone: THREE.Object3D, dir: THREE.Vector3): void {
  bone.getWorldQuaternion(_wq);
  _dir.set(0, 1, 0).applyQuaternion(_wq);
  turnWorld(bone, _turn.setFromUnitVectors(_dir, dir));
}

/** Turns a bone about a world axis through its head. */
function turn(bone: THREE.Object3D, axis: THREE.Vector3, deg: number): void {
  turnWorld(bone, _turn.setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg)));
}

/** Puts the model (in the rest pose, not yet scaled or turned) in the ready stance. Missing bones are skipped. */
export function poseReady(model: THREE.Object3D): void {
  model.updateMatrixWorld(true);
  const bone = (name: string) => model.getObjectByName(name);
  const A = (name: string, x: number, y: number, z: number) => {
    const b = bone(name);
    if (b) aim(b, fromBlender(x, y, z));
  };
  const T = (name: string, x: number, y: number, z: number, deg: number) => {
    const b = bone(name);
    if (b) turn(b, fromBlender(x, y, z), deg);
  };
  T('spine_01', 1, 0, 0, 5);
  T('spine_02', 0, 0, 1, -8);
  T('neck_01', 0, 0, 1, 6);
  A('thigh_l', 0.14, -0.45, -0.88);
  A('calf_l', 0.06, 0.12, -0.99);
  A('thigh_r', -0.16, 0.18, -0.97);
  A('calf_r', -0.04, 0.6, -0.8);
  A('foot_l', 0.1, -0.55, -0.83);
  A('foot_r', -0.15, -0.5, -0.85);
  A('ball_l', 0.12, -1, 0);
  A('ball_r', -0.25, -1, 0);
  A('upperarm_r', -0.32, 0.02, -0.95);
  A('lowerarm_r', -0.12, -0.88, -0.45);
  A('upperarm_l', 0.34, -0.2, -0.92);
  A('lowerarm_l', -0.02, -0.85, -0.45);
  A('hand_r', -0.05, -0.85, -0.5);
  A('hand_l', 0.0, -0.75, -0.3);
  // fingers curl round the grip (right) and loosely (left)
  for (const [s, curl] of [
    ['r', 80],
    ['l', 50],
  ] as const) {
    const a = bone(`index_01_${s}`);
    const c = bone(`pinky_01_${s}`);
    if (!a || !c) continue;
    const axis = c.getWorldPosition(new THREE.Vector3()).sub(a.getWorldPosition(new THREE.Vector3())).normalize();
    if (s === 'l') axis.negate();
    for (const f of ['index', 'middle', 'ring', 'pinky']) {
      for (const k of [1, 2, 3]) {
        const b = bone(`${f}_0${k}_${s}`);
        if (b) turn(b, axis, curl * 0.9);
      }
    }
    const thumb = bone(`thumb_02_${s}`);
    if (thumb) turn(thumb, axis, curl * 0.4);
  }
  model.updateMatrixWorld(true);
}
