// The replica's look in the game: the model from replica.glb turned into the
// A3 toon style (three-step ramp, outlines), stood in a ready stance, with its
// suit lights carrying the link and its pistons kept joined.
//
// The view takes over the asset's scene (it re-materials it in place), so one
// asset makes one view.
import * as THREE from 'three';
import type { FxContent } from '../../content/index';
import { normalOutlineMaterial, OUTLINE, PALETTE, type MaterialKit } from '../materials';
import type { ReplicaAsset } from './load';
import { shadowCopy, skinnedXrayMaterial } from './outline';
import { poseReady } from './stance';

export interface ReplicaView {
  /** the replica, feet at y = 0, facing +x (the actor layer's forward) */
  root: THREE.Group;
  /** the meshes that bend with the skeleton (for the animation tasks) */
  skinned: THREE.SkinnedMesh[];
  /**
   * The suit lights and flashes. `level`: suit light strength (see lightLevel).
   * `relicFlash`: 0 to 1, the lights and the relic slits flash violet (relic guard or counter).
   * `hurt`: 0 to 1, the white flash over the whole suit when hit. `sheen`: 0 to 1, the pale
   * close-dodge sheen. `slit`: strength of the violet chest slit and power core (1 = the relic's hue).
   *
   * The two flashes are told apart by colour and by shape: a hurt fills the whole suit
   * white; a relic flash leaves the plates dark and lights only the edge (setRim), the
   * lights and the slits, in violet.
   */
  setLights(level: number, relicFlash: number, hurt: number, sheen?: number, slit?: number): void;
  /** The rim light round the replica's edge (see suitRimColor), in place of the capsule's rim shell. */
  setRim(color: THREE.Color, strength: number): void;
  /** Turns each piston half to face its partner. Call after the pose changes, every frame. */
  updatePistons(): void;
  dispose(): void;
}

// ---- suit light strength ------------------------------------------------------

/**
 * How bright the suit lights are (1 = the player's hue at full strength).
 * `level`: the eased fx.json suit.lights value for the link's depth (dim at tier 0,
 * bright at tier 3). `breathe`: the slow breathing of the deep light (1 = none); it
 * shows more the deeper the link, and not at all at tier 0.
 */
export function lightLevel(tier: 0 | 1 | 2 | 3, level: number, breathe: number): number {
  const weight = tier / 3;
  return (level > 0 ? level : 0) * (1 - (1 - breathe) * weight);
}

/**
 * The colour of the suit's rim light. At rest it is the player's hue, like the suit
 * lights: violet is the relic's alone. A relic guard or counter (`relicFlash`, 0 to 1)
 * turns it the relic's violet while the flash lasts; a close dodge (`shimmer`, 0 to 1)
 * washes it pale. Writes to `out` and returns it.
 */
export function suitRimColor(out: THREE.Color, hue: THREE.Color, relicHue: THREE.Color, dodgeHue: THREE.Color, relicFlash: number, shimmer: number): THREE.Color {
  const clamp = (v: number) => (v > 0 ? Math.min(1, v) : 0);
  return out.copy(hue).lerp(relicHue, clamp(relicFlash)).lerp(dodgeHue, clamp(shimmer));
}

// ---- pistons ------------------------------------------------------------------

export interface PistonPair {
  cyl: THREE.Object3D;
  rod: THREE.Object3D;
  /** each half's rest rotation (on its bone), whose +Y points at the partner */
  cylRest: THREE.Quaternion;
  rodRest: THREE.Quaternion;
}

const PISTON = /^piston_(.+)_(cyl|rod)$/;

/**
 * Finds every piston's two halves (`piston_<joint>_cyl` on one bone and
 * `piston_<joint>_rod` on the next) and records their rest rotations. Call it in
 * the rest pose, before anything bends.
 */
export function findPistons(root: THREE.Object3D): PistonPair[] {
  const halves = new Map<string, { cyl?: THREE.Object3D; rod?: THREE.Object3D }>();
  root.traverse((o) => {
    const m = PISTON.exec(o.name);
    // the part itself rides a bone; a multi-material part's own child meshes don't count
    if (!m || !(o.parent as THREE.Bone | null)?.isBone) return;
    const h = halves.get(m[1]) ?? {};
    h[m[2] as 'cyl' | 'rod'] = o;
    halves.set(m[1], h);
  });
  const pairs: PistonPair[] = [];
  for (const h of halves.values()) {
    if (!h.cyl || !h.rod) continue;
    pairs.push({ cyl: h.cyl, rod: h.rod, cylRest: h.cyl.quaternion.clone(), rodRest: h.rod.quaternion.clone() });
  }
  return pairs;
}

const _Y = new THREE.Vector3(0, 1, 0);
const _target = new THREE.Vector3();
const _rest = new THREE.Vector3();
const _turn = new THREE.Quaternion();

/** Turns `half` (from its rest rotation) so its +Y points at `partner`'s pivot. */
function aimHalf(half: THREE.Object3D, rest: THREE.Quaternion, partner: THREE.Object3D): void {
  partner.getWorldPosition(_target);
  half.parent!.worldToLocal(_target);
  _target.sub(half.position);
  if (_target.lengthSq() < 1e-12) return;
  _target.normalize();
  _rest.copy(_Y).applyQuaternion(rest);
  // the smallest turn from the rest direction, so the half keeps its roll
  _turn.setFromUnitVectors(_rest, _target);
  half.quaternion.multiplyQuaternions(_turn, rest);
}

/**
 * Keeps every piston joined: each half turns to face its partner's pivot. The
 * order of the two halves doesn't matter: a half's pivot never moves on its
 * bone (turning the cylinder doesn't move the point the rod aims at), and each
 * half reads fresh matrices for itself, because getWorldPosition and
 * worldToLocal refresh their own object's chain of parents before reading
 * (three r160). Neither half relies on the other having refreshed a bone first
 * (checked by swapping the order on a bent, stale-matrix joint).
 *
 * No whole-model matrix update here (this runs every frame): getWorldPosition
 * and worldToLocal each refresh only their own object's chain of parents,
 * which is all the maths reads. `_root` stays for callers' clarity.
 */
export function aimPistons(_root: THREE.Object3D, pairs: readonly PistonPair[]): void {
  for (const p of pairs) {
    aimHalf(p.cyl, p.cylRest, p.rod);
    aimHalf(p.rod, p.rodRest, p.cyl);
  }
}

// ---- the view -----------------------------------------------------------------

/** The replica's height in the game: the capsule it replaces (world units). */
export const REPLICA_HEIGHT = 1.45;

/** Materials (by name in replica.glb) that get an outline, and its world thickness. */
const OUTLINED: Record<string, number> = {
  MI_Superhero_Male: OUTLINE,
  undersuit: OUTLINE,
  plate: OUTLINE,
  accent: OUTLINE,
  mech: OUTLINE * 0.6,
  rod: OUTLINE * 0.5,
  blade: OUTLINE * 0.5,
};
/** Parts that cast shadows. */
const SHADOW_PARTS = new Set(['undersuit', 'helmet']);
/** Parts that show through cover as a violet silhouette (the capsule's x-ray). */
const XRAY_PARTS = new Set(['undersuit', 'helmet']);

const isUnder = (o: THREE.Object3D | null, name: string): boolean => {
  for (let p = o; p; p = p.parent) if (p.name === name) return true;
  return false;
};

/** Adds the toon rim light (fresnel, view space) to a toon material, driven by shared uniforms. `power`: fx.json suit.rim.power. */
function withRim(m: THREE.MeshToonMaterial, rim: { uRimColor: { value: THREE.Color }; uRimStrength: { value: number } }, power: number): void {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = rim.uRimColor;
    shader.uniforms.uRimStrength = rim.uRimStrength;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 uRimColor;\nuniform float uRimStrength;\nvoid main() {')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // orthographic camera: the view direction is +z in view space
        // an edge only: the model has many side-on faces, so a soft rim would tint the whole suit
        float rimK = pow( 1.0 - clamp( abs( normal.z ), 0.0, 1.0 ), ${power.toFixed(2)} ) * uRimStrength;
        totalEmissiveRadiance += uRimColor * rimK;`,
      );
  };
  m.customProgramCacheKey = () => `replica-toon-rim-${power.toFixed(2)}`;
}

export function createReplicaView(asset: ReplicaAsset, kit: MaterialKit, fx: FxContent): ReplicaView {
  const model = asset.scene;
  model.updateMatrixWorld(true);
  // pistons are found in the rest pose, before the stance bends anything
  const pistons = findPistons(model);
  poseReady(model);
  aimPistons(model, pistons);

  const owned: THREE.Material[] = [];
  const own = <T extends THREE.Material>(m: T): T => {
    owned.push(m);
    return m;
  };
  const hue = new THREE.Color(fx.player.hue);
  const rim = { uRimColor: { value: hue.clone() }, uRimStrength: { value: 0 } };
  const relicHue = new THREE.Color(fx.relic.hue);
  const dodgeHue = new THREE.Color(fx.closeDodge.hue);
  // the suit lights (light_*) and the relic slits (relic_*): unlit, colour set every frame
  const lights = own(new THREE.MeshBasicMaterial({ color: hue, toneMapped: false }));
  const relic = own(new THREE.MeshBasicMaterial({ color: relicHue, toneMapped: false }));
  // the arc cutter's edge is the player's colour at full strength, like the slash
  const edge = kit.glow(fx.player.hue);
  const toons: THREE.MeshToonMaterial[] = [];
  const toonFor = new Map<THREE.Material, THREE.MeshToonMaterial>();
  const replaced = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const geometries = new Set<THREE.BufferGeometry>();
  const skinned: THREE.SkinnedMesh[] = [];
  const meshes: THREE.Mesh[] = [];
  model.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });

  /** outline materials by world thickness; the model's scale is set below */
  const outlines = new Map<number, THREE.MeshBasicMaterial>();
  const xray = own(skinnedXrayMaterial(PALETTE.violet, 0.45, 0.8));
  const toOutline: [THREE.Mesh, number][] = [];

  for (const mesh of meshes) {
    geometries.add(mesh.geometry);
    const src = mesh.material as THREE.MeshStandardMaterial;
    const name = src.name;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      skinned.push(mesh as THREE.SkinnedMesh);
      // posed bounds move with the bones; never cull the replica by its rest pose
      mesh.frustumCulled = false;
    }
    if (src.map) textures.add(src.map);
    mesh.receiveShadow = false;
    if (name === 'light') {
      replaced.add(src);
      mesh.material = isUnder(mesh, 'arc_edge') ? edge : lights;
      mesh.castShadow = false;
    } else if (name === 'relic') {
      replaced.add(src);
      mesh.material = relic;
      mesh.castShadow = false;
    } else if (name === 'visor') {
      // clear glass: the face shows through; a glossy sheen from the hold's lights
      src.depthWrite = false;
      src.roughness = 0.12;
      src.metalness = 0.1;
      owned.push(src);
      mesh.castShadow = false;
      mesh.renderOrder = 2;
    } else {
      replaced.add(src);
      let t = toonFor.get(src);
      if (!t) {
        t = own(new THREE.MeshToonMaterial({ color: src.color, map: src.map, gradientMap: kit.gradientMap, side: src.side, emissive: '#000000' }));
        t.name = name;
        withRim(t, rim, fx.suit.rim.power);
        toonFor.set(src, t);
        toons.push(t);
      }
      mesh.material = t;
      // the hold has shadow-casting point lights (six passes each): only the big
      // silhouette parts cast, which is all a shadow this size shows
      mesh.castShadow = SHADOW_PARTS.has(mesh.name);
      const thickness = OUTLINED[name];
      if (thickness) toOutline.push([mesh, thickness]);
    }
    if (XRAY_PARTS.has(mesh.name)) {
      const x = shadowCopy(mesh, xray, `${mesh.name}_xray`);
      x.renderOrder = 10;
    }
  }
  for (const m of replaced) m.dispose();

  // stand it up: forward (+z in the file) turned to the game's +x, scaled to the
  // capsule's height, feet on the deck
  const holder = new THREE.Group();
  holder.name = 'replica';
  holder.rotation.y = Math.PI / 2;
  holder.add(model);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  const height = Math.max(1e-3, box.max.y - box.min.y);
  const scale = REPLICA_HEIGHT / height;
  model.scale.setScalar(scale);
  model.position.y = -box.min.y * scale;

  for (const [mesh, world] of toOutline) {
    let m = outlines.get(world);
    if (!m) {
      m = own(normalOutlineMaterial(world / scale));
      outlines.set(world, m);
    }
    shadowCopy(mesh, m, `${mesh.name}_outline`);
  }

  const root = new THREE.Group();
  root.add(holder);
  root.updateMatrixWorld(true);

  const lightColor = new THREE.Color();
  const flashColor = new THREE.Color();
  const white = new THREE.Color('#ffffff');
  return {
    root,
    skinned,
    setLights(level, relicFlash, hurt, sheen = 0, slit = 1) {
      const f = THREE.MathUtils.clamp(relicFlash, 0, 1);
      // the link's lights in the player's colour; a relic guard or counter washes them violet
      lightColor.copy(hue).multiplyScalar(level);
      flashColor.copy(relicHue).multiplyScalar(Math.max(level, 1));
      lights.color.copy(lightColor).lerp(flashColor, f);
      relic.color.copy(relicHue).multiplyScalar(Math.max(0, slit)).lerp(white, 0.45 * f);
      // the suit: a pale sheen after a close dodge, white when hurt
      flashColor.setRGB(0, 0, 0).lerp(dodgeHue, THREE.MathUtils.clamp(sheen, 0, 1));
      flashColor.r += 0.85 * hurt;
      flashColor.g += 0.85 * hurt;
      flashColor.b += 0.85 * hurt;
      for (const t of toons) t.emissive.copy(flashColor);
    },
    setRim(color, strength) {
      rim.uRimColor.value.copy(color);
      rim.uRimStrength.value = strength;
    },
    updatePistons() {
      aimPistons(model, pistons);
    },
    dispose() {
      root.removeFromParent();
      for (const m of owned) m.dispose();
      for (const g of geometries) g.dispose();
      for (const t of textures) t.dispose();
      // the skeletons' bone textures (shadow copies share their source's skeleton)
      for (const sk of new Set(skinned.map((m) => m.skeleton))) sk.dispose();
    },
  };
}
