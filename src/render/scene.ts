// The cargo hold: a derelict ship's hold built around the 16 x 12 arena, in the
// A3 "Night shift" look. Static geometry plus the night lighting rig.
//
// Layout (world = rule coords: x across, z down, y up; camera looks from +x +z):
// - The playable floor is 0..w by 0..d, a slab with 2x2 checker tiles.
// - Behind the arena's back (z = 0) and left (x = 0) edges there is a storage
//   ledge (LEDGE wide) behind a low safety rail, with crates, barrels, a grow
//   rack and a heater on it, then the walls (3.2 tall, 0.3 thick, trim at 0.9).
//   Nothing on the ledge is reachable: the rules keep actors inside 0..w, 0..d.
// - The front edges (x = w, z = d) are the open edge of the deck, so walls
//   never hide the fight.
import * as THREE from 'three';
import type { Vec2 } from '../rules/types';
import { PALETTE, toonMesh, type MaterialKit } from './materials';

export const LEDGE = 1.2;
export const WALL_T = 0.3;
export const WALL_H = 3.2;
const SLAB = 0.45;

export interface Hold {
  group: THREE.Group;
  /** Everything the camera must keep in view (whole hold, walls included). */
  bounds: THREE.Box3;
  /**
   * Animates lights (lamp flicker, blinking indicators). `t` in seconds.
   * `dip` (0-1): how far the cabin lights sag right now, while the ship pulls
   * away (0 = normal). The lamps take the full dip, the fill light a third of it.
   */
  update(t: number, dip?: number): void;
  dispose(): void;
}

/** Deterministic pseudo-random in 0..1 from an integer seed (stable layout). */
function rand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function buildHold(w: number, d: number, pillars: readonly { pos: Vec2; r: number }[], kit: MaterialKit): Hold {
  const group = new THREE.Group();
  group.name = 'hold';
  const geoms: THREE.BufferGeometry[] = [];
  const g = <T extends THREE.BufferGeometry>(geo: T): T => {
    geoms.push(geo);
    return geo;
  };
  const box = (sx: number, sy: number, sz: number) => g(new THREE.BoxGeometry(sx, sy, sz));
  const add = (mesh: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D => {
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  /** Outlined toon box centred at (x, y, z). */
  const block = (sx: number, sy: number, sz: number, color: string, x: number, y: number, z: number, outline = true) =>
    add(toonMesh(box(sx, sy, sz), kit.toon(color), kit, outline ? undefined : 0), x, y, z) as THREE.Mesh;

  // ---- floor: dark slab, checker tiles 1.96 with gaps, ledge decking --------
  const slab = block(w + LEDGE, SLAB, d + LEDGE, PALETTE.dark, (w - LEDGE) / 2, -SLAB / 2 - 0.002, (d - LEDGE) / 2);
  slab.castShadow = false;
  const tileGeo = g(new THREE.PlaneGeometry(1.96, 1.96));
  tileGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < Math.ceil(w / 2); i++) {
    for (let j = 0; j < Math.ceil(d / 2); j++) {
      const t = new THREE.Mesh(tileGeo, kit.toon((i + j) % 2 ? PALETTE.floor2 : PALETTE.floor));
      t.receiveShadow = true;
      add(t, i * 2 + 1, 0.001, j * 2 + 1);
    }
  }
  // ledge decking: grating plates
  const plateGeo = g(new THREE.PlaneGeometry(LEDGE - 0.08, 0.92));
  plateGeo.rotateX(-Math.PI / 2);
  for (let x = 0.5; x < w; x += 1) {
    const p = new THREE.Mesh(plateGeo, kit.toon(PALETTE.metal));
    p.receiveShadow = true;
    p.rotation.y = Math.PI / 2;
    add(p, x, 0.001, -LEDGE / 2);
  }
  for (let z = 0.5; z < d; z += 1) {
    const p = new THREE.Mesh(plateGeo, kit.toon(PALETTE.metal));
    p.receiveShadow = true;
    add(p, -LEDGE / 2, 0.001, z);
  }
  // front deck edges: steel kerb, so the open edge of the deck reads
  block(w + LEDGE, 0.06, 0.12, PALETTE.steel, (w - LEDGE) / 2, 0.03, d + 0.06);
  block(0.12, 0.06, d + LEDGE, PALETTE.steel, w + 0.06, 0.03, (d - LEDGE) / 2);

  // ---- walls (back z<0, left x<0): don't cast shadows -----------------------
  const wallZ = -LEDGE - WALL_T / 2;
  const wallX = -LEDGE - WALL_T / 2;
  const span = w + LEDGE + WALL_T;
  const spanZ = d + LEDGE + WALL_T;
  const back = block(span, WALL_H, WALL_T, PALETTE.wall, (w - LEDGE - WALL_T) / 2, WALL_H / 2, wallZ);
  const left = block(WALL_T, WALL_H, spanZ - WALL_T, PALETTE.wall, wallX, WALL_H / 2, (d - LEDGE) / 2);
  back.castShadow = false;
  left.castShadow = false;
  const noShadow = (m: THREE.Mesh) => {
    m.castShadow = false;
    return m;
  };
  // trim strip at y = 0.9, top cap, base skirting
  noShadow(block(span, 0.08, 0.06, PALETTE.trim, back.position.x, 0.9, -LEDGE + 0.03));
  noShadow(block(0.06, 0.08, spanZ - WALL_T, PALETTE.trim, -LEDGE + 0.03, 0.9, left.position.z));
  noShadow(block(span, 0.14, WALL_T + 0.1, PALETTE.dark, back.position.x, WALL_H, wallZ));
  noShadow(block(WALL_T + 0.1, 0.14, spanZ - WALL_T, PALETTE.dark, wallX, WALL_H, left.position.z));
  noShadow(block(span, 0.18, 0.05, PALETTE.dark, back.position.x, 0.09, -LEDGE + 0.02));
  noShadow(block(0.05, 0.18, spanZ - WALL_T, PALETTE.dark, -LEDGE + 0.02, 0.09, left.position.z));
  // vertical ribs every 4 units
  for (let x = 0; x <= w; x += 4) noShadow(block(0.22, WALL_H - 0.1, 0.12, PALETTE.steel, x, (WALL_H - 0.1) / 2, -LEDGE + 0.06));
  for (let z = 4; z <= d; z += 4) noShadow(block(0.12, WALL_H - 0.1, 0.22, PALETTE.steel, -LEDGE + 0.06, (WALL_H - 0.1) / 2, z));
  // pipes running along the walls
  const pipeGeoX = g(new THREE.CylinderGeometry(0.07, 0.07, span, 10));
  pipeGeoX.rotateZ(Math.PI / 2);
  const pipeGeoZ = g(new THREE.CylinderGeometry(0.07, 0.07, spanZ - WALL_T, 10));
  pipeGeoZ.rotateX(Math.PI / 2);
  for (const y of [2.35, 2.6]) {
    noShadow(add(toonMesh(pipeGeoX, kit.toon(PALETTE.metal), kit), back.position.x, y, -LEDGE + 0.12) as THREE.Mesh);
    noShadow(add(toonMesh(pipeGeoZ, kit.toon(PALETTE.metal), kit), -LEDGE + 0.12, y, left.position.z) as THREE.Mesh);
  }
  // sealed cargo door on the back wall
  const doorX = w * 0.62;
  noShadow(block(2.6, 2.2, 0.08, PALETTE.dark, doorX, 1.1, -LEDGE + 0.04));
  for (let k = 0; k < 4; k++) noShadow(block(2.4, 0.06, 0.1, PALETTE.metal, doorX, 0.35 + k * 0.5, -LEDGE + 0.06));
  noShadow(block(0.1, 2.2, 0.12, PALETTE.trim, doorX - 1.35, 1.1, -LEDGE + 0.06));
  noShadow(block(0.1, 2.2, 0.12, PALETTE.trim, doorX + 1.35, 1.1, -LEDGE + 0.06));

  // ---- safety rail along the back and left arena edges ---------------------
  const railH = 0.55;
  const postGeo = g(new THREE.CylinderGeometry(0.04, 0.04, railH, 6));
  for (let x = 0; x <= w; x += 2) add(toonMesh(postGeo, kit.toon(PALETTE.steel), kit), x, railH / 2, -0.08);
  for (let z = 2; z <= d; z += 2) add(toonMesh(postGeo, kit.toon(PALETTE.steel), kit), -0.08, railH / 2, z);
  block(w, 0.05, 0.05, PALETTE.steel, w / 2, railH, -0.08);
  block(0.05, 0.05, d, PALETTE.steel, -0.08, railH, d / 2);
  block(w, 0.03, 0.03, PALETTE.trim, w / 2, railH * 0.5, -0.08, false);
  block(0.03, 0.03, d, PALETTE.trim, -0.08, railH * 0.5, d / 2, false);

  // ---- pillars --------------------------------------------------------------
  // Support columns, cut at PILLAR_H so they never hide much of the floor behind
  // them from the iso camera (the replica also shows through as a silhouette).
  const PILLAR_H = 2.0;
  for (const p of pillars) {
    const r = p.r * 0.92;
    const shaft = g(new THREE.CylinderGeometry(r * 0.82, r * 0.82, PILLAR_H, 8));
    add(toonMesh(shaft, kit.toon(PALETTE.steel), kit), p.pos.x, PILLAR_H / 2, p.pos.z);
    const base = g(new THREE.CylinderGeometry(r, r * 1.05, 0.35, 8));
    add(toonMesh(base, kit.toon(PALETTE.metal), kit), p.pos.x, 0.175, p.pos.z);
    const band = g(new THREE.CylinderGeometry(r * 0.88, r * 0.88, 0.12, 8));
    add(toonMesh(band, kit.toon(PALETTE.trim), kit), p.pos.x, 0.9, p.pos.z);
    const cap = g(new THREE.CylinderGeometry(r * 0.95, r * 0.95, 0.2, 8));
    add(toonMesh(cap, kit.toon(PALETTE.dark), kit), p.pos.x, PILLAR_H, p.pos.z);
    const lamp = new THREE.Mesh(g(new THREE.CylinderGeometry(r * 0.5, r * 0.5, 0.04, 8)), kit.glow(PALETTE.lamp));
    add(lamp, p.pos.x, PILLAR_H + 0.11, p.pos.z);
  }

  // ---- crates and barrels on the ledge --------------------------------------
  const crate = (s: number, x: number, z: number, seed: number, y = 0) => {
    const color = rand(seed) > 0.5 ? PALETTE.crate : PALETTE.crate2;
    const c = block(s, s, s, color, x, y + s / 2, z);
    c.rotation.y = (rand(seed + 9) - 0.5) * 0.25;
    // slats: a darker band around the middle and a wooden lid strip
    const band = new THREE.Mesh(box(s + 0.02, s * 0.14, s + 0.02), kit.toon(PALETTE.wood));
    band.receiveShadow = true;
    c.add(band);
    const lid = new THREE.Mesh(box(s * 0.9, 0.03, s * 0.18), kit.toon(PALETTE.wood));
    lid.position.y = s / 2 + 0.015;
    c.add(lid);
    return c;
  };
  const barrel = (x: number, z: number, color: string) => {
    const geo = g(new THREE.CylinderGeometry(0.32, 0.32, 0.85, 12));
    add(toonMesh(geo, kit.toon(color), kit), x, 0.425, z);
    const ring = g(new THREE.CylinderGeometry(0.335, 0.335, 0.06, 12));
    add(new THREE.Mesh(ring, kit.toon(PALETTE.dark)), x, 0.6, z);
  };
  const L = -LEDGE / 2 - 0.05;
  // back ledge (z < 0)
  crate(1.0, 0.7, L, 1);
  crate(0.8, 1.75, L + 0.1, 2);
  crate(0.7, 0.75, L + 0.05, 3, 1.0);
  barrel(3.1, L + 0.1, PALETTE.seat);
  barrel(3.8, L, PALETTE.metal);
  crate(1.0, 13.0, L, 4);
  crate(1.0, 14.1, L, 5);
  crate(0.8, 13.5, L, 6, 1.0);
  crate(0.9, 15.4, L + 0.05, 7);
  // left ledge (x < 0)
  crate(1.0, L, 2.2, 8);
  crate(0.75, L + 0.05, 3.2, 9);
  barrel(L + 0.1, 6.4, PALETTE.metal);
  barrel(L, 7.1, PALETTE.seat);
  crate(0.9, L, 11.3, 10);
  crate(0.65, L, 11.3, 11, 0.9);

  // grow rack (left ledge, z 8.2..9.8) with teal grow strip and planters
  const rackZ = 9.0;
  block(0.7, 1.4, 1.7, PALETTE.dark, L, 0.7, rackZ);
  for (const y of [0.45, 0.95]) {
    block(0.75, 0.06, 1.75, PALETTE.steel, L, y, rackZ);
    for (let k = -1; k <= 1; k++) {
      const leaf = g(new THREE.SphereGeometry(0.16, 8, 6));
      add(toonMesh(leaf, kit.toon('#4f8a5a'), kit), L + 0.05, y + 0.15, rackZ + k * 0.5);
    }
    const strip = new THREE.Mesh(box(0.05, 0.03, 1.6), kit.glow(PALETTE.grow));
    add(strip, L + 0.3, y + 0.42, rackZ);
  }
  // heater unit (left ledge) with an ember grille
  block(0.6, 0.8, 0.9, PALETTE.metal, L, 0.4, 4.6);
  const grille = new THREE.Mesh(box(0.04, 0.3, 0.6), kit.glow(PALETTE.ember));
  add(grille, L + 0.31, 0.45, 4.6);
  // violet status panel on the back wall
  block(0.9, 0.7, 0.08, PALETTE.dark, 10.0, 1.7, -LEDGE + 0.05);
  const indicators: THREE.Mesh[] = [];
  for (let k = 0; k < 3; k++) {
    const m = new THREE.Mesh(box(0.14, 0.14, 0.04), kit.toonUnique(PALETTE.dark, PALETTE.violet, 1));
    add(m, 9.75 + k * 0.25, 1.75, -LEDGE + 0.1);
    indicators.push(m);
  }
  // wall lamp fixtures (glowing) over the lamp pools
  const fixture = (x: number, z: number, alongX: boolean) => {
    const f = new THREE.Mesh(box(alongX ? 0.8 : 0.12, 0.14, alongX ? 0.12 : 0.8), kit.glow(PALETTE.lamp));
    add(f, x, 2.95, z);
  };
  fixture(4.0, -LEDGE + 0.08, true);
  fixture(-LEDGE + 0.08, 7.5, false);

  // ---- lights ---------------------------------------------------------------
  // Night recipe (A3), positions and ranges scaled from the 10 x 8 mockup room.
  const ambient = new THREE.AmbientLight(PALETTE.ambient, 0.55);
  group.add(ambient);
  const sun = new THREE.DirectionalLight(PALETTE.moon, 0.5);
  sun.position.set(w / 2 + 4, 8, d / 2 + 10);
  sun.target.position.set(w / 2, 0, d / 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -14;
  sc.right = 14;
  sc.top = 14;
  sc.bottom = -14;
  sc.near = 1;
  sc.far = 40;
  sun.shadow.bias = -0.0008;
  sun.shadow.radius = 3;
  group.add(sun, sun.target);

  const point = (color: string, intensity: number, dist: number, decay: number, x: number, y: number, z: number, shadow: boolean) => {
    const l = new THREE.PointLight(color, intensity, dist, decay);
    l.position.set(x, y, z);
    if (shadow) {
      l.castShadow = true;
      l.shadow.mapSize.set(512, 512);
      l.shadow.bias = -0.004;
      l.shadow.radius = 4;
      l.shadow.camera.near = 0.2;
      l.shadow.camera.far = dist;
    }
    group.add(l);
    return l;
  };
  // two warm lamp pools, each near a pillar, so the pillars throw long shadows
  const lampA = point(PALETTE.lamp, 30, 11, 1.4, 4.0, 2.7, 2.0, true);
  const lampB = point(PALETTE.lamp, 28, 11, 1.4, 12.6, 2.7, 9.4, true);
  point(PALETTE.violet, 14, 7, 1.4, 10.0, 2.0, -0.4, false); // violet accent (status panel)
  point(PALETTE.grow, 11, 6, 1.4, -0.2, 1.4, rackZ, false); // teal grow-light
  point(PALETTE.ember, 6, 4, 1.6, 0.2, 0.7, 4.6, false); // small warm fill (heater)

  const bounds = new THREE.Box3(
    new THREE.Vector3(-LEDGE - WALL_T, -SLAB, -LEDGE - WALL_T),
    new THREE.Vector3(w + 0.12, WALL_H + 0.07, d + 0.12),
  );

  return {
    group,
    bounds,
    update(t, dip = 0) {
      const lamps = 1 - dip;
      lampA.intensity = (30 + Math.sin(t * 13) * 0.8 + Math.sin(t * 3.1) * 1.2) * lamps;
      lampB.intensity = (28 + Math.sin(t * 11.3 + 1) * 0.8 + Math.sin(t * 2.7 + 2) * 1.2) * lamps;
      ambient.intensity = 0.55 * (1 - dip / 3);
      indicators.forEach((m, k) => {
        (m.material as THREE.MeshToonMaterial).emissiveIntensity = Math.sin(t * 2.2 + k * 1.7) > 0 ? 1.2 : 0.25;
      });
    },
    dispose() {
      for (const geo of geoms) geo.dispose();
      group.traverse((o) => {
        if (o instanceof THREE.Light) o.dispose();
      });
    },
  };
}
