// Actor views: the player's replica, the four enemy kinds and enemy bolts.
// Reads GameState only. Each actor is drawn at a position interpolated between
// the previous and current simulation step (see Interpolator).
import * as THREE from 'three';
import type { Enemy, EnemyKind, GameState, Projectile, Vec2 } from '../rules/types';
import { ACTOR_OUTLINE, PALETTE, rimMaterial, toonMesh, type MaterialKit } from './materials';

/** A jump longer than this in one step (phase step, restart) snaps instead of sliding. */
const SNAP_DIST = 2.5;

/**
 * Fixed-timestep interpolation. When the sim has advanced since the last frame
 * (s.time changed), each entity's "previous" position becomes the one it had at
 * the last rendered sim time and "current" its new position; the actor is drawn
 * at lerp(previous, current, alpha). When several steps ran between two frames
 * the previous position is from the last rendered step rather than the step
 * just before, which only matters at very low frame rates.
 */
class Interpolator {
  private prev = new Map<string, Vec2>();
  private curr = new Map<string, Vec2>();
  private time = NaN;
  private seen = new Set<string>();
  private advanced = false;

  begin(simTime: number): void {
    this.advanced = simTime !== this.time;
    this.time = simTime;
    this.seen.clear();
  }

  at(key: string, pos: Vec2, alpha: number, out: Vec2): Vec2 {
    this.seen.add(key);
    let c = this.curr.get(key);
    let p = this.prev.get(key);
    if (!c || !p) {
      c = { ...pos };
      p = { ...pos };
      this.curr.set(key, c);
      this.prev.set(key, p);
    } else if (this.advanced) {
      p.x = c.x;
      p.z = c.z;
      c.x = pos.x;
      c.z = pos.z;
      if (Math.hypot(c.x - p.x, c.z - p.z) > SNAP_DIST) {
        p.x = c.x;
        p.z = c.z;
      }
    }
    out.x = p.x + (c.x - p.x) * alpha;
    out.z = p.z + (c.z - p.z) * alpha;
    return out;
  }

  end(): void {
    for (const k of [...this.curr.keys()]) {
      if (!this.seen.has(k)) {
        this.curr.delete(k);
        this.prev.delete(k);
      }
    }
  }
}

/** Rotation about y that turns the model's local +x toward `dir`. */
const yawOf = (dir: Vec2) => Math.atan2(-dir.z, dir.x);

/** Angle-aware smoothing so turning never spins the long way round. */
function turnToward(current: number, target: number, k: number): number {
  let d = target - current;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return current + d * k;
}

interface EnemyView {
  kind: EnemyKind;
  root: THREE.Group;
  /** rises, crouches and turns; child of root */
  body: THREE.Group;
  ring: THREE.Mesh;
  eyes: THREE.MeshBasicMaterial;
  eyeColor: THREE.Color;
  antennaTip?: THREE.MeshBasicMaterial;
  spawnT0: number;
  yaw: number;
  /** per-view materials to dispose */
  owned: THREE.Material[];
}

export interface ActorLayer {
  group: THREE.Group;
  update(s: GameState, alpha: number): void;
  dispose(): void;
}

const ENEMY_COLORS: Record<EnemyKind, { body: string; accent: string; eye: string }> = {
  rusher: { body: '#8a3f34', accent: PALETTE.dark, eye: '#ff5a3d' },
  shooter: { body: '#7a7048', accent: PALETTE.dark, eye: '#ffd25e' },
  jammer: { body: '#3e5f63', accent: PALETTE.dark, eye: '#ff4fa0' },
  elite: { body: '#5a2630', accent: '#33262c', eye: '#ff8a3d' },
};

/**
 * `spawnDuration`: seconds an enemy spends in 'spawning' (content), used to
 * work out how far it has risen. Without it, the first spawning timer seen for
 * each enemy is taken as the full duration.
 */
export function createActorLayer(kit: MaterialKit, spawnDuration?: number): ActorLayer {
  const group = new THREE.Group();
  group.name = 'actors';
  const geoms: THREE.BufferGeometry[] = [];
  const g = <T extends THREE.BufferGeometry>(geo: T): T => {
    geoms.push(geo);
    return geo;
  };
  const interp = new Interpolator();
  const tmp: Vec2 = { x: 0, z: 0 };

  // ---- shared geometry -----------------------------------------------------
  const blobGeo = g(new THREE.CircleGeometry(0.34, 24));
  blobGeo.rotateX(-Math.PI / 2);
  const ringGeo = g(new THREE.RingGeometry(0.55, 0.75, 32));
  ringGeo.rotateX(-Math.PI / 2);

  const blob = (scale = 1) => {
    const m = new THREE.Mesh(blobGeo, kit.blob);
    m.position.y = 0.012;
    m.scale.setScalar(scale);
    m.renderOrder = 1;
    return m;
  };
  /** outlined toon part added to `parent` */
  const part = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, outline = ACTOR_OUTLINE) => {
    const m = toonMesh(geo, mat, kit, outline);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const glowPart = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // ---- player replica: capsule + sphere head, navy, faint violet rim --------
  const capsuleGeo = g(new THREE.CapsuleGeometry(0.26, 0.5, 4, 12));
  const headGeo = g(new THREE.SphereGeometry(0.22, 16, 12));
  const visorGeo = g(new THREE.BoxGeometry(0.08, 0.07, 0.26));
  const bladeGeo = g(new THREE.BoxGeometry(0.5, 0.05, 0.06));
  const player = new THREE.Group();
  const playerBody = new THREE.Group();
  player.add(playerBody, blob(1.15));
  const navy = kit.toon(PALETTE.replica);
  part(playerBody, capsuleGeo, navy, 0, 0.52, 0);
  part(playerBody, headGeo, kit.toon('#3a5a90'), 0, 1.26, 0);
  glowPart(playerBody, visorGeo, kit.glow(PALETTE.violet), 0.2, 1.28, 0);
  const blade = part(playerBody, bladeGeo, kit.toon(PALETTE.steel), 0.22, 0.62, 0.34, 0.015);
  const bladeEdge = glowPart(blade, g(new THREE.BoxGeometry(0.46, 0.015, 0.07)), kit.glow(PALETTE.violet), 0.02, 0.03, 0);
  void bladeEdge;
  const rim = rimMaterial(PALETTE.violet, 0.55);
  const rimBody = new THREE.Mesh(capsuleGeo, rim);
  rimBody.position.y = 0.52;
  rimBody.scale.setScalar(1.06);
  const rimHead = new THREE.Mesh(headGeo, rim);
  rimHead.position.y = 1.26;
  rimHead.scale.setScalar(1.06);
  playerBody.add(rimBody, rimHead);
  // x-ray silhouette: drawn only where something (a pillar, a crate) hides the replica
  const xray = new THREE.MeshBasicMaterial({
    color: PALETTE.violet,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    depthFunc: THREE.GreaterDepth,
    toneMapped: false,
  });
  for (const [geo, y] of [[capsuleGeo, 0.52], [headGeo, 1.26]] as const) {
    const m = new THREE.Mesh(geo, xray);
    m.position.y = y;
    m.renderOrder = 10;
    playerBody.add(m);
  }
  group.add(player);
  let playerYaw = 0;

  // ---- enemy geometry --------------------------------------------------------
  // rusher: low and wide, a squat shell with front claws and an eye slit
  const rusherBody = g(new THREE.SphereGeometry(1, 16, 10));
  rusherBody.scale(0.42, 0.3, 0.56);
  const rusherClaw = g(new THREE.ConeGeometry(0.08, 0.32, 6));
  rusherClaw.rotateZ(-Math.PI / 2);
  const rusherEye = g(new THREE.BoxGeometry(0.08, 0.09, 0.5));
  const rusherFin = g(new THREE.BoxGeometry(0.42, 0.1, 0.08));
  // shooter: tall and thin, tapering mast with a barrel head
  const shooterMast = g(new THREE.CylinderGeometry(0.12, 0.2, 1.3, 10));
  const shooterHead = g(new THREE.BoxGeometry(0.3, 0.26, 0.26));
  const shooterBarrel = g(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 8));
  shooterBarrel.rotateZ(-Math.PI / 2);
  const shooterEye = g(new THREE.BoxGeometry(0.04, 0.08, 0.16));
  const shooterFoot = g(new THREE.CylinderGeometry(0.28, 0.32, 0.1, 10));
  // jammer: floating drum with banding and an antenna
  const drum = g(new THREE.CylinderGeometry(0.42, 0.42, 0.5, 18));
  const drumBand = g(new THREE.CylinderGeometry(0.445, 0.445, 0.07, 18));
  const antenna = g(new THREE.CylinderGeometry(0.02, 0.025, 0.6, 6));
  const antennaTip = g(new THREE.SphereGeometry(0.07, 10, 8));
  const jamEye = g(new THREE.BoxGeometry(0.04, 0.1, 0.3));
  const emitter = g(new THREE.CircleGeometry(0.22, 18));
  emitter.rotateX(Math.PI / 2);
  // elite: a hulking brute, built at normal size then scaled 2x
  const eliteTorso = g(new THREE.CapsuleGeometry(0.3, 0.3, 4, 12));
  eliteTorso.scale(0.9, 1, 1.15);
  const eliteHead = g(new THREE.SphereGeometry(0.15, 12, 10));
  const elitePad = g(new THREE.SphereGeometry(0.17, 12, 8));
  const eliteHorn = g(new THREE.ConeGeometry(0.05, 0.22, 6));
  const eliteLeg = g(new THREE.CylinderGeometry(0.09, 0.11, 0.35, 8));
  const eliteEye = g(new THREE.BoxGeometry(0.03, 0.035, 0.2));

  const views = new Map<number, EnemyView>();

  function buildEnemy(e: Enemy): EnemyView {
    const col = ENEMY_COLORS[e.kind];
    const root = new THREE.Group();
    const body = new THREE.Group();
    const owned: THREE.Material[] = [];
    const eyes = new THREE.MeshBasicMaterial({ color: col.eye, toneMapped: false });
    owned.push(eyes);
    const bodyMat = kit.toon(col.body);
    const accent = kit.toon(col.accent);
    let antennaMat: THREE.MeshBasicMaterial | undefined;
    let shadow = 1.3;

    switch (e.kind) {
      case 'rusher':
        part(body, rusherBody, bodyMat, 0, 0.32, 0);
        part(body, rusherFin, accent, -0.05, 0.6, 0);
        part(body, rusherClaw, accent, 0.42, 0.14, 0.26);
        part(body, rusherClaw, accent, 0.42, 0.14, -0.26);
        glowPart(body, rusherEye, eyes, 0.36, 0.4, 0);
        shadow = 1.6;
        break;
      case 'shooter':
        part(body, shooterFoot, accent, 0, 0.05, 0);
        part(body, shooterMast, bodyMat, 0, 0.75, 0);
        part(body, shooterHead, bodyMat, 0, 1.5, 0);
        part(body, shooterBarrel, accent, 0.3, 1.47, 0);
        glowPart(body, shooterEye, eyes, 0.16, 1.56, 0);
        shadow = 1.0;
        break;
      case 'jammer': {
        const hover = new THREE.Group();
        hover.name = 'hover';
        hover.position.y = 1.0;
        part(hover, drum, bodyMat, 0, 0, 0);
        part(hover, drumBand, accent, 0, 0.17, 0, 0.015);
        part(hover, drumBand, accent, 0, -0.17, 0, 0.015);
        part(hover, antenna, kit.toon(PALETTE.steel), -0.12, 0.55, 0.1, 0.012);
        antennaMat = new THREE.MeshBasicMaterial({ color: col.eye, toneMapped: false });
        owned.push(antennaMat);
        glowPart(hover, antennaTip, antennaMat, -0.12, 0.88, 0.1);
        glowPart(hover, jamEye, eyes, 0.42, 0.02, 0);
        glowPart(hover, emitter, eyes, 0, -0.26, 0);
        body.add(hover);
        shadow = 1.3;
        break;
      }
      case 'elite': {
        const brute = new THREE.Group();
        brute.scale.setScalar(2);
        const o = ACTOR_OUTLINE / 2;
        part(brute, eliteLeg, accent, 0, 0.17, 0.16, o);
        part(brute, eliteLeg, accent, 0, 0.17, -0.16, o);
        part(brute, eliteTorso, bodyMat, 0, 0.66, 0, o);
        part(brute, eliteHead, bodyMat, 0.16, 1.02, 0, o);
        part(brute, elitePad, accent, -0.02, 0.9, 0.34, o);
        part(brute, elitePad, accent, -0.02, 0.9, -0.34, o);
        const h1 = part(brute, eliteHorn, kit.toon('#d8d2c4'), 0.12, 1.18, 0.08, o);
        const h2 = part(brute, eliteHorn, kit.toon('#d8d2c4'), 0.12, 1.18, -0.08, o);
        h1.rotation.x = 0.4;
        h2.rotation.x = -0.4;
        glowPart(brute, eliteEye, eyes, 0.29, 1.04, 0);
        body.add(brute);
        shadow = 2.6;
        break;
      }
    }

    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: PALETTE.violet,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    owned.push(ring.material as THREE.Material);
    ring.position.y = 0.02;
    ring.scale.setScalar(e.radius / 0.5);
    root.add(body, ring, blob(shadow));
    group.add(root);
    return {
      kind: e.kind,
      root,
      body,
      ring,
      eyes,
      eyeColor: new THREE.Color(col.eye),
      antennaTip: antennaMat,
      spawnT0: Math.max(spawnDuration ?? e.t, 1e-3),
      yaw: yawOf(e.aimDir),
      owned,
    };
  }

  function removeEnemy(id: number, v: EnemyView): void {
    group.remove(v.root);
    for (const m of v.owned) m.dispose();
    views.delete(id);
  }

  const white = new THREE.Color('#ffffff');

  function updateEnemy(v: EnemyView, e: Enemy, alpha: number, t: number): void {
    const p = interp.at(`e${e.id}`, e.pos, alpha, tmp);
    v.root.position.set(p.x, 0, p.z);
    v.yaw = turnToward(v.yaw, yawOf(e.aimDir), 0.35);
    v.body.rotation.y = v.yaw;

    // spawning: rises up through the deck inside a fading violet ring
    if (e.state === 'spawning') {
      v.spawnT0 = Math.max(v.spawnT0, e.t);
      const k = THREE.MathUtils.clamp(1 - e.t / v.spawnT0, 0, 1);
      const ease = k * k * (3 - 2 * k);
      const height = v.kind === 'elite' ? 2.6 : 1.6;
      v.body.position.y = -(1 - ease) * height;
      v.body.scale.setScalar(0.7 + 0.3 * ease);
      (v.ring.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k * k);
      v.ring.scale.setScalar((e.radius / 0.5) * (1 + 0.5 * k));
      v.ring.visible = true;
    } else {
      v.body.position.y = 0;
      v.body.scale.setScalar(1);
      v.ring.visible = false;
    }

    // windup: crouch and eyes flare toward white; attack: lean in
    const flare = e.state === 'windup' ? 0.5 + 0.5 * Math.sin(t * 40) : 0;
    v.eyes.color.copy(v.eyeColor).lerp(white, flare * 0.7);
    if (e.state === 'windup') {
      v.body.scale.y *= 0.9;
      v.body.rotation.z = 0.08;
    } else if (e.state === 'attack') {
      v.body.rotation.z = -0.25;
    } else {
      v.body.rotation.z = 0;
    }

    if (v.kind === 'jammer') {
      const hover = v.body.getObjectByName('hover');
      if (hover) {
        hover.position.y = 1.0 + Math.sin(t * 2.4 + e.id) * 0.08;
        hover.rotation.y = t * 0.8;
      }
      if (v.antennaTip) v.antennaTip.color.copy(v.eyeColor).multiplyScalar(Math.sin(t * 6 + e.id) > 0 ? 1 : 0.25);
    }
  }

  // ---- projectiles: small glowing bolts ----------------------------------------
  const boltCoreGeo = g(new THREE.SphereGeometry(0.1, 10, 8));
  boltCoreGeo.scale(2.2, 1, 1);
  const boltCoreMat = kit.glow('#fff1c2');
  const haloMat = new THREE.SpriteMaterial({
    map: kit.glowTex,
    color: '#ff9a4a',
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const floorGlowGeo = g(new THREE.PlaneGeometry(1, 1));
  floorGlowGeo.rotateX(-Math.PI / 2);
  const floorGlowMat = new THREE.MeshBasicMaterial({
    map: kit.glowTex,
    color: '#ff8a3d',
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const BOLT_Y = 1.1;
  const bolts = new Map<number, THREE.Group>();
  const buildBolt = (): THREE.Group => {
    const b = new THREE.Group();
    const core = new THREE.Mesh(boltCoreGeo, boltCoreMat);
    core.name = 'core';
    core.position.y = BOLT_Y;
    const halo = new THREE.Sprite(haloMat);
    halo.position.y = BOLT_Y;
    halo.scale.setScalar(0.95);
    const floor = new THREE.Mesh(floorGlowGeo, floorGlowMat);
    floor.position.y = 0.02;
    floor.scale.setScalar(0.9);
    b.add(core, halo, floor);
    group.add(b);
    return b;
  };
  const updateBolt = (b: THREE.Group, pr: Projectile, alpha: number) => {
    const p = interp.at(`p${pr.id}`, pr.pos, alpha, tmp);
    b.position.set(p.x, 0, p.z);
    const core = b.getObjectByName('core');
    if (core) core.rotation.y = yawOf(pr.vel);
    const s = (pr.radius / 0.15) * 1;
    b.scale.setScalar(s);
  };

  return {
    group,
    update(s, alpha) {
      const t = s.time;
      interp.begin(s.time);

      // player
      const pl = s.player;
      const pp = interp.at('player', pl.pos, alpha, tmp);
      player.position.set(pp.x, 0, pp.z);
      playerYaw = turnToward(playerYaw, yawOf(pl.facing), 0.45);
      playerBody.rotation.y = playerYaw;
      if (pl.hp <= 0) {
        playerBody.rotation.z = -Math.PI / 2 + 0.15;
        playerBody.position.y = 0.26;
      } else {
        playerBody.rotation.z = pl.dash.active > 0 ? -0.35 : 0;
        playerBody.position.y = Math.sin(t * 3) * 0.02;
      }

      // enemies
      const alive = new Set<number>();
      for (const e of s.enemies) {
        if (e.state === 'dead') continue;
        alive.add(e.id);
        let v = views.get(e.id);
        if (!v || v.kind !== e.kind) {
          if (v) removeEnemy(e.id, v);
          v = buildEnemy(e);
          views.set(e.id, v);
        }
        updateEnemy(v, e, alpha, t);
      }
      for (const [id, v] of views) if (!alive.has(id)) removeEnemy(id, v);

      // projectiles
      const live = new Set<number>();
      for (const pr of s.projectiles) {
        live.add(pr.id);
        let b = bolts.get(pr.id);
        if (!b) {
          b = buildBolt();
          bolts.set(pr.id, b);
        }
        updateBolt(b, pr, alpha);
      }
      for (const [id, b] of bolts) {
        if (!live.has(id)) {
          group.remove(b);
          bolts.delete(id);
        }
      }

      interp.end();
    },
    dispose() {
      for (const [id, v] of views) removeEnemy(id, v);
      for (const b of bolts.values()) group.remove(b);
      bolts.clear();
      for (const geo of geoms) geo.dispose();
      rim.dispose();
      xray.dispose();
      haloMat.dispose();
      floorGlowMat.dispose();
    },
  };
}
