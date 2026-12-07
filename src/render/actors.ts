// Actor views: the player's replica, the four enemy kinds and enemy bolts.
// Reads GameState only. Each actor is drawn at a position interpolated between
// the previous and current simulation step (see Interpolator).
import * as THREE from 'three';
import type { Enemy, EnemyKind, GameEvent, GameState, Projectile, Vec2 } from '../rules/types';
import type { FxContent, ReplicaContent } from '../content/index';
import { ACTOR_OUTLINE, PALETTE, rimMaterial, toonMesh, xrayMaterial, type MaterialKit } from './materials';
import type { ReplicaAsset } from './replica/load';
import { createReplicaView, lightLevel, suitRimColor, type ReplicaView } from './replica/view';
import { createAnimator, type Animator } from './replica/animator';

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
  /** this view's own toon materials: their emissive is the white hit flash */
  flashMats: THREE.MeshToonMaterial[];
  /** 1 right after a hit, fading to 0 */
  flash: number;
  /** the flash (or death pop) now showing is the relic's: violet, not the player's white */
  relic: boolean;
  /** pale pulse while a lunging kind winds up (0 = none) */
  windup: number;
  /** seconds left of the death pop (0 = alive) */
  dying: number;
  /** floor-level extras hidden during the death pop */
  ground: THREE.Object3D[];
}

export interface ActorLayer {
  group: THREE.Group;
  /**
   * Reacts to this frame's events at once (hit flash, death pop, hurt flash),
   * even while a hit-stop holds the poses.
   */
  applyEvents(events: readonly GameEvent[]): void;
  /**
   * Poses every actor. `dt`: visual seconds since the last frame (0 while
   * paused). `frozen`: a hit-stop is on, so poses and interpolation hold still
   * and only the flashes are refreshed.
   */
  /** `calm`: the "reduce flashing" setting; wind-up glows hold steady instead of pulsing. */
  /**
   * `holdWorld`: a close dodge's beat. Enemies and bolts hold the pose they had;
   * the replica keeps moving, so the player's own response is never frozen.
   */
  /**
   * `strikeDt`: real seconds this frame took, given on a hit-stop's frames only (else 0).
   * The replica's swing uses it to reach its hit frame during the freeze (animator.strike).
   */
  update(s: GameState, alpha: number, dt?: number, frozen?: boolean, calm?: boolean, holdWorld?: boolean, strikeDt?: number): void;
  /** Where an enemy is drawn this frame (interpolated), or undefined if it has no view. */
  enemyPosition(id: number): THREE.Vector3 | undefined;
  /** Where the replica is drawn this frame (interpolated). */
  playerPosition(): THREE.Vector3;
  /** Swaps the capsule for the replica model. Until this is called, the capsule shows. */
  setReplica(asset: ReplicaAsset): void;
  /** Restart or debug jump: the replica's clips go back to the spawn clip at once (nothing while it is the capsule). */
  resetReplica(): void;
  /** The replica's clip names (empty while it is the capsule), for the debug panel. */
  replicaClips(): string[];
  /** Debug: plays one of the replica's clips on the whole body. */
  playReplicaClip(name: string): void;
  dispose(): void;
}

// Body colours. Eyes, rim light and floor glow use the kind's own hue from
// fx.json (rusher red-orange, shooter amber, jammer teal, elite magenta).
const ENEMY_COLORS: Record<EnemyKind, { body: string; accent: string }> = {
  rusher: { body: '#b8604c', accent: PALETTE.dark },
  shooter: { body: '#7a7048', accent: PALETTE.dark },
  jammer: { body: '#3e5f63', accent: PALETTE.dark },
  elite: { body: '#57264a', accent: '#33262c' },
};
const ENEMY_KIND_LIST: readonly EnemyKind[] = ['rusher', 'shooter', 'jammer', 'elite'];

/** What the replica's clips need from the game (see replica/animator.ts). Without it the model holds its ready stance. */
export interface ReplicaAnimOptions {
  content: ReplicaContent;
  /**
   * The tier's speeds now, read once a frame. The caller may hand back the same
   * object every time (no allocation per frame); it is read at once, never kept.
   */
  speeds(s: GameState): ReplicaSpeeds;
}

export interface ReplicaSpeeds {
  /** the link tier's attack speed (link.json tierMods) */
  attackSpeed: number;
  /** the player's top run speed (player.json speed times the tier's moveSpeed) */
  runSpeed: number;
}

/**
 * `spawnDuration`: seconds an enemy spends in 'spawning' (content), used to
 * work out how far it has risen. A function, read each time an enemy appears,
 * so a live edit in the debug panel applies to the next spawn. Without it, the
 * first spawning timer seen for each enemy is taken as the full duration.
 */
const NO_CLIPS: string[] = [];

export function createActorLayer(kit: MaterialKit, fx: FxContent, spawnDuration?: () => number, anim?: ReplicaAnimOptions): ActorLayer {
  const group = new THREE.Group();
  group.name = 'actors';
  /** the "reduce flashing" setting, as of this frame's update() */
  let calmNow = false;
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
  const plainPart = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, outline = ACTOR_OUTLINE) => {
    const m = toonMesh(geo, mat, kit, outline);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const part = plainPart;
  const glowPart = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // ---- player replica -------------------------------------------------------
  // Until the model (replica.glb) has loaded, and if it fails to, the replica is
  // the old capsule with a sphere head, navy, with a faint violet rim. setReplica
  // swaps it for the model, whose suit lights carry the link instead of the
  // capsule's body tint, seams and tier rings.
  const capsuleGeo = g(new THREE.CapsuleGeometry(0.26, 0.5, 4, 12));
  const headGeo = g(new THREE.SphereGeometry(0.22, 16, 12));
  const visorGeo = g(new THREE.BoxGeometry(0.08, 0.07, 0.26));
  const bladeGeo = g(new THREE.BoxGeometry(0.5, 0.05, 0.06));
  const player = new THREE.Group();
  const playerBody = new THREE.Group();
  /** the capsule fallback's own parts; the model replaces them */
  const capsule = new THREE.Group();
  capsule.name = 'capsule';
  playerBody.add(capsule);
  let replica: ReplicaView | null = null;
  /** plays the model's clips; null for the capsule, or a model with no clips */
  let animator: Animator | null = null;
  /** the attack speed as of the last update, for swings arriving with this frame's events */
  let attackSpeedNow = 1;
  /** the player's ground velocity, from the rule positions between sim steps */
  const playerVel: Vec2 = { x: 0, z: 0 };
  const lastSim = { x: 0, z: 0, time: NaN };
  /** the asset the current replica view owns (see setReplica) */
  let replicaAsset: ReplicaAsset | null = null;
  player.add(playerBody, blob(1.15));
  // a faint violet pool under the replica, so it is never lost in the dark either
  const playerGlowMat = new THREE.MeshBasicMaterial({
    map: kit.glowTex,
    color: PALETTE.violet,
    transparent: true,
    opacity: fx.depthGlow.floor[0],
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const playerGlowGeo = g(new THREE.PlaneGeometry(2.4, 2.4));
  playerGlowGeo.rotateX(-Math.PI / 2);
  const playerGlow = new THREE.Mesh(playerGlowGeo, playerGlowMat);
  playerGlow.position.y = 0.014;
  playerGlow.renderOrder = 1;
  player.add(playerGlow);
  // one thin ring on the deck per tier reached (1 Synced, 2 Deep, 3 Resonant): the
  // tiers can be counted at a glance, with no colour needed
  const tierRings = fx.depthGlow.rings.radius.map((r) => {
    const geo = g(new THREE.RingGeometry(r - fx.depthGlow.rings.width / 2, r + fx.depthGlow.rings.width / 2, 48));
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: fx.relic.hue,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.02;
    mesh.renderOrder = 2;
    mesh.visible = false;
    player.add(mesh);
    return { mesh, mat, on: 0 };
  });
  // the replica's own materials: their emissive is its white flash when hurt
  const playerMats = [kit.toonUnique(PALETTE.replica), kit.toonUnique('#3a5a90')];
  part(capsule, capsuleGeo, playerMats[0], 0, 0.52, 0);
  part(capsule, headGeo, playerMats[1], 0, 1.26, 0);
  let hurtFlash = 0;
  // the replica's own lights (visor, blade edge) are the player's colour, not the relic's violet
  glowPart(capsule, visorGeo, kit.glow(fx.player.hue), 0.2, 1.28, 0);
  const blade = part(capsule, bladeGeo, kit.toon(PALETTE.steel), 0.22, 0.62, 0.34, 0.015);
  const bladeEdge = glowPart(blade, g(new THREE.BoxGeometry(0.46, 0.015, 0.07)), kit.glow(fx.player.hue), 0.02, 0.03, 0);
  void bladeEdge;
  const dg = fx.depthGlow;
  const relicHue = new THREE.Color(fx.relic.hue);
  const dodgeHue = new THREE.Color(fx.closeDodge.hue);
  const rim = rimMaterial(PALETTE.violet, dg.rim[0]);
  const rimColor = rim.uniforms.uColor.value as THREE.Color;
  // Deep link: seams of violet light crawl up the body (strongest at Tier 3). Thin
  // bright lines on the replica's own shape, so its outline and pose stay readable.
  const seams = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: relicHue.clone() }, uStrength: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vP;
      void main() {
        vP = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uStrength, uTime;
      varying vec3 vP;
      void main() {
        float ang = atan(vP.z, vP.x);
        float wave = sin(vP.y * 13.0 + sin(ang * 2.0 + uTime * 0.6) * 1.7 - uTime);
        float line = smoothstep(0.8, 0.97, wave);
        float a = line * uStrength;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.5 * line) * a, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  for (const [geo, y] of [[capsuleGeo, 0.52], [headGeo, 1.26]] as const) {
    const m = new THREE.Mesh(geo, seams);
    m.position.y = y;
    m.scale.setScalar(1.025);
    capsule.add(m);
  }
  /** what the replica shows of the link right now, eased toward the current tier's values */
  const glow = { rim: dg.rim[0], floor: dg.floor[0], floorSize: dg.floorSize[0], body: dg.body[0], bleed: dg.bleed[0], set: false };
  /** tier change: +1 right after a tier-up (a kick of rim light and a small swell), -1 after a tier-down (a dip) */
  let tierKick = 0;
  /** close dodge: 1 right after it, fading; a pale sheen over the replica */
  let shimmer = 0;
  /** relic guard or counter: 1 right after it, fading; the suit lights flash violet */
  let relicFlash = 0;
  /** the suit light strength set by the last update (kept for flashes during a hit-stop) */
  let suitLevel = lightLevel(0, fx.suit.lights[0], 1);
  /** the model's own lights, eased toward the tier's values like `glow` */
  const suit = { lights: fx.suit.lights[0], slit: fx.suit.relicSlit[0], rim: fx.suit.rim.strength[0] };
  const playerHue = new THREE.Color(fx.player.hue);
  const suitRim = new THREE.Color(fx.player.hue);
  let seamTime = 0;
  let glowTime = 0;
  const playerEmissive = new THREE.Color();
  const paintPlayer = (): void => {
    if (replica) {
      const calmK = calmNow ? fx.relic.calmScale : 1;
      const sheen = Math.min(1, shimmer * fx.closeDodge.sheen * (calmNow ? fx.closeDodge.calmScale : 1));
      replica.setLights(suitLevel, relicFlash * calmK, hurtFlash, sheen, suit.slit);
      return;
    }
    // capsule: violet from inside at depth, a pale sheen after a close dodge, white when hurt
    playerEmissive.copy(relicHue).multiplyScalar(glow.body);
    playerEmissive.lerp(dodgeHue, Math.min(1, shimmer * fx.closeDodge.sheen * (calmNow ? fx.closeDodge.calmScale : 1)));
    playerEmissive.r += 0.85 * hurtFlash;
    playerEmissive.g += 0.85 * hurtFlash;
    playerEmissive.b += 0.85 * hurtFlash;
    for (const m of playerMats) m.emissive.copy(playerEmissive);
  };
  const rimBody = new THREE.Mesh(capsuleGeo, rim);
  rimBody.position.y = 0.52;
  rimBody.scale.setScalar(1.06);
  const rimHead = new THREE.Mesh(headGeo, rim);
  rimHead.position.y = 1.26;
  rimHead.scale.setScalar(1.06);
  capsule.add(rimBody, rimHead);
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
    capsule.add(m);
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
  // pale back plate: the top of the shell, so the dome is light from above
  const rusherPlate = g(new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, 1.0));
  rusherPlate.scale(0.44, 0.32, 0.585);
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
  /** ids whose `enemyDied` event has arrived: their view plays the death pop instead of vanishing (true: the relic's kill) */
  const died = new Map<number, boolean>();

  // per kind: rim light (fresnel shell), see-through silhouette behind cover, floor glow
  const hueMats = {} as Record<EnemyKind, { rim: THREE.ShaderMaterial; xray: THREE.ShaderMaterial; floor: THREE.MeshBasicMaterial }>;
  for (const k of ENEMY_KIND_LIST) {
    hueMats[k] = {
      rim: rimMaterial(fx.enemyHues[k], fx.rim.strength, 1.9),
      // the elite is twice the size, so its own parts sit further apart
      xray: xrayMaterial(fx.enemyHues[k], 0.45, k === 'elite' ? 1.5 : 0.8),
      floor: new THREE.MeshBasicMaterial({
        map: kit.glowTex,
        color: fx.enemyHues[k],
        transparent: true,
        opacity: fx.rim.floorGlow,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    };
  }
  const hueGlowGeo = g(new THREE.PlaneGeometry(1, 1));
  hueGlowGeo.rotateX(-Math.PI / 2);

  function buildEnemy(e: Enemy): EnemyView {
    const col = { ...ENEMY_COLORS[e.kind], eye: fx.enemyHues[e.kind] };
    const hue = hueMats[e.kind];
    const root = new THREE.Group();
    const body = new THREE.Group();
    const owned: THREE.Material[] = [];
    const flashMats: THREE.MeshToonMaterial[] = [];
    const eyes = new THREE.MeshBasicMaterial({ color: col.eye, toneMapped: false });
    owned.push(eyes);
    /** this view's own toon material (so it can flash white by itself) */
    const own = (color: string) => {
      const m = new THREE.MeshToonMaterial({ color, gradientMap: kit.gradientMap, emissive: '#000000' });
      owned.push(m);
      flashMats.push(m);
      return m;
    };
    const bodyMat = own(col.body);
    const accent = own(col.accent);
    /** an outlined part with a rim-light shell in the kind's hue; `main` parts also show through cover */
    const part = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, outline = ACTOR_OUTLINE, main = false) => {
      const m = plainPart(parent, geo, mat, x, y, z, outline);
      const shell = new THREE.Mesh(geo, hue.rim);
      shell.scale.setScalar(1.07);
      m.add(shell);
      if (main) {
        const x2 = new THREE.Mesh(geo, hue.xray);
        x2.renderOrder = 10;
        m.add(x2);
      }
      return m;
    };
    let antennaMat: THREE.MeshBasicMaterial | undefined;
    let shadow = 1.3;

    switch (e.kind) {
      case 'rusher': {
        part(body, rusherBody, bodyMat, 0, 0.32, 0, ACTOR_OUTLINE, true);
        // pale fin and claws: the low, wide shape still reads with no colour at all
        const bone = own('#d8d2c4');
        part(body, rusherPlate, bone, 0, 0.32, 0);
        part(body, rusherFin, bone, -0.05, 0.62, 0);
        part(body, rusherClaw, bone, 0.42, 0.14, 0.26);
        part(body, rusherClaw, bone, 0.42, 0.14, -0.26);
        glowPart(body, rusherEye, eyes, 0.36, 0.4, 0);
        shadow = 1.6;
        break;
      }
      case 'shooter':
        part(body, shooterFoot, accent, 0, 0.05, 0);
        part(body, shooterMast, bodyMat, 0, 0.75, 0, ACTOR_OUTLINE, true);
        part(body, shooterHead, bodyMat, 0, 1.5, 0, ACTOR_OUTLINE, true);
        part(body, shooterBarrel, accent, 0.3, 1.47, 0);
        glowPart(body, shooterEye, eyes, 0.16, 1.56, 0);
        shadow = 1.0;
        break;
      case 'jammer': {
        const hover = new THREE.Group();
        hover.name = 'hover';
        hover.position.y = 1.0;
        part(hover, drum, bodyMat, 0, 0, 0, ACTOR_OUTLINE, true);
        part(hover, drumBand, accent, 0, 0.17, 0, 0.015);
        part(hover, drumBand, accent, 0, -0.17, 0, 0.015);
        plainPart(hover, antenna, kit.toon(PALETTE.steel), -0.12, 0.55, 0.1, 0.012);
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
        part(brute, eliteTorso, bodyMat, 0, 0.66, 0, o, true);
        part(brute, eliteHead, bodyMat, 0.16, 1.02, 0, o, true);
        part(brute, elitePad, accent, -0.02, 0.9, 0.34, o);
        part(brute, elitePad, accent, -0.02, 0.9, -0.34, o);
        const hornMat = own('#d8d2c4');
        const h1 = part(brute, eliteHorn, hornMat, 0.12, 1.18, 0.08, o);
        const h2 = part(brute, eliteHorn, hornMat, 0.12, 1.18, -0.08, o);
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
    // a pool of the kind's colour on the deck, so it is never lost in the dark
    const floorGlow = new THREE.Mesh(hueGlowGeo, hue.floor);
    floorGlow.position.y = 0.014;
    floorGlow.scale.setScalar(e.radius * 6.5);
    floorGlow.renderOrder = 1;
    const shadowBlob = blob(shadow);
    root.add(body, ring, shadowBlob, floorGlow);
    group.add(root);
    return {
      kind: e.kind,
      root,
      body,
      ring,
      eyes,
      eyeColor: new THREE.Color(col.eye),
      antennaTip: antennaMat,
      spawnT0: Math.max(spawnDuration?.() ?? e.t, 1e-3),
      yaw: yawOf(e.aimDir),
      owned,
      flashMats,
      flash: 0,
      relic: false,
      windup: 0,
      dying: 0,
      ground: [shadowBlob, floorGlow, ring],
    };
  }

  function removeEnemy(id: number, v: EnemyView): void {
    group.remove(v.root);
    for (const m of v.owned) m.dispose();
    views.delete(id);
  }

  const white = new THREE.Color('#ffffff');

  const flashColor = new THREE.Color();
  const setFlash = (v: EnemyView): void => {
    const f = v.dying > 0 ? 1 : v.flash;
    // struck by the player: white. Struck by the relic: the relic's violet, never the player's white.
    if (v.relic && f >= v.windup) flashColor.copy(relicHue).multiplyScalar(f);
    else flashColor.setScalar(Math.max(f, v.windup));
    for (const m of v.flashMats) m.emissive.copy(flashColor);
    if (f > 0) v.eyes.color.copy(v.eyeColor).lerp(v.relic ? relicHue : white, f);
  };

  /** The death pop: the body, flashed white, flattens into the deck and is gone. */
  function updateDying(v: EnemyView, dt: number): boolean {
    v.dying -= dt;
    if (v.dying <= 0) return false;
    const k = 1 - v.dying / fx.hitFlash.deathDuration;
    const wide = 1 + 0.45 * k;
    v.body.scale.set(wide, Math.max(0.03, 1 - k * k), wide);
    v.body.position.set(0, 0, 0);
    for (const o of v.ground) o.visible = false;
    setFlash(v);
    return true;
  }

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
    v.body.position.x = 0;
    v.body.position.z = 0;
    // struck: a quick swell with the white flash
    v.body.scale.multiplyScalar(1 + 0.14 * v.flash);

    // windup: crouch and eyes flare toward white; attack: lean in
    const flare = e.state === 'windup' ? (calmNow ? 0.75 : 0.5 + 0.5 * Math.sin(t * 40)) : 0;
    v.eyes.color.copy(v.eyeColor).lerp(white, flare * 0.7);
    // lunging kinds (rusher, elite) also pulse pale all over: a value cue that needs no colour
    const lunger = v.kind === 'rusher' || v.kind === 'elite';
    const beat = calmNow ? 0.6 : 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * fx.windup.pulseHz);
    v.windup = e.state === 'windup' && lunger ? fx.windup.flare * (fx.windup.flareFloor + (1 - fx.windup.flareFloor) * beat) : 0;
    if (e.state === 'windup') {
      // crouch and tremble: the windup reads by motion alone
      v.body.scale.y *= fx.windup.crouch;
      v.body.rotation.z = 0.1;
      v.body.position.x = Math.sin(t * 61 + e.id) * 0.022;
      v.body.position.z = Math.sin(t * 47 + e.id * 2) * 0.022;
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
    applyEvents(events) {
      for (const ev of events) {
        if (ev.type === 'hit') {
          const v = views.get(ev.targetId);
          if (v) {
            v.flash = 1;
            v.relic = ev.relic === true;
            setFlash(v);
          }
        } else if (ev.type === 'enemyDied') {
          died.set(ev.id, ev.relic === true);
        } else if (ev.type === 'playerHurt') {
          hurtFlash = 1;
          paintPlayer();
        } else if (ev.type === 'tierUp') {
          tierKick = 1;
        } else if (ev.type === 'tierDown') {
          tierKick = -1;
        } else if (ev.type === 'closeDodge') {
          shimmer = 1;
          paintPlayer();
        } else if (ev.type === 'relicGuard' || ev.type === 'relicCounter') {
          relicFlash = 1;
          paintPlayer();
        }
        animator?.onEvent(ev, attackSpeedNow);
      }
    },
    enemyPosition: (id) => views.get(id)?.root.position,
    playerPosition: () => player.position,
    setReplica(asset) {
      // Ownership: the view takes the asset over (its scene becomes the view's
      // root) and frees its geometry and textures when disposed. So a second
      // call with the same asset would dispose what the new view is about to
      // use: ignore it. A different asset replaces the old view as before.
      if (asset === replicaAsset) return;
      // build the new view and its animator first: if either throws, the old
      // ones (or the capsule) stay as they were, never half replaced
      const view = createReplicaView(asset, kit, fx);
      let next: Animator | null = null;
      try {
        if (anim && asset.clips.length > 0) next = createAnimator(view.root, asset.clips, anim.content);
      } catch (err) {
        view.dispose();
        throw err;
      }
      replicaAsset = asset;
      animator?.dispose();
      animator = next;
      replica?.dispose();
      replica = view;
      capsule.removeFromParent();
      playerBody.add(replica.root);
      // the suit lights show the tiers now: no floor rings
      for (const ring of tierRings) ring.mesh.visible = false;
      paintPlayer();
    },
    resetReplica() {
      animator?.reset();
      replica?.updatePistons();
    },
    replicaClips: () => animator?.names() ?? NO_CLIPS,
    playReplicaClip(name) {
      animator?.play(name);
    },
    update(s, alpha, dt = 0, frozen = false, calm = false, holdWorld = false, strikeDt = 0) {
      calmNow = calm;
      if (frozen) {
        // hit-stop: every pose holds (flashes were set by applyEvents), except that a
        // swing on its way to its hit frame arrives there, so the freeze shows the cut landing
        if (animator && strikeDt > 0) {
          animator.strike(strikeDt);
          replica?.updatePistons();
        }
        return;
      }
      const t = s.time;
      interp.begin(s.time);
      hurtFlash = Math.max(0, hurtFlash - dt / fx.hitFlash.hurtDuration);
      shimmer = Math.max(0, shimmer - dt / fx.closeDodge.life);
      relicFlash = Math.max(0, relicFlash - dt / fx.relic.glyph.life);
      tierKick -= Math.sign(tierKick) * Math.min(Math.abs(tierKick), dt / fx.tierPulse.kickLife);

      // link depth on the replica: rim, floor pool, glow from inside and seams, per tier
      const tier = s.link.tier;
      const k = glow.set ? Math.min(1, dt * dg.easePerSec) : 1;
      glow.set = true;
      glow.rim += (dg.rim[tier] - glow.rim) * k;
      glow.floor += (dg.floor[tier] - glow.floor) * k;
      glow.floorSize += (dg.floorSize[tier] - glow.floorSize) * k;
      glow.body += (dg.body[tier] - glow.body) * k;
      glow.bleed += (dg.bleed[tier] - glow.bleed) * k;
      seamTime += dt * dg.veinSpeed;
      // the deep light breathes slowly; steady with "reduce flashing" on
      glowTime += dt;
      const breathe = calm ? 1 : 1 - dg.breatheDepth * (0.5 + 0.5 * Math.sin(glowTime * Math.PI * 2 * dg.breatheHz));
      const calmK = calm ? fx.tierPulse.calmScale : 1;
      const up = Math.max(0, tierKick);
      const down = Math.max(0, -tierKick);
      rim.uniforms.uStrength.value = Math.max(0, glow.rim * (1 - fx.tierPulse.dip * down) + fx.tierPulse.kick * up * up * calmK);
      rimColor.set(PALETTE.violet).lerp(dodgeHue, shimmer * (calm ? fx.closeDodge.calmScale : 1));
      seams.uniforms.uStrength.value = glow.bleed * breathe;
      seams.uniforms.uTime.value = seamTime;
      playerGlowMat.opacity = Math.min(1, glow.floor * (1 + fx.tierPulse.floorBoost * up * calmK));
      if (replica) {
        // the model: the suit lights carry the tier, the rim light runs over its toon shading
        suit.lights += (fx.suit.lights[tier] - suit.lights) * k;
        suit.slit += (fx.suit.relicSlit[tier] - suit.slit) * k;
        suit.rim += (fx.suit.rim.strength[tier] - suit.rim) * k;
        suitLevel = lightLevel(tier, suit.lights, breathe);
        // the edge light: the player's hue, stronger with the tier, kicked by a tier-up like the capsule's;
        // a relic guard or counter turns it violet and bright for the length of the flash
        const flash = relicFlash * (calm ? fx.relic.calmScale : 1);
        suitRimColor(suitRim, playerHue, relicHue, dodgeHue, flash, shimmer * (calm ? fx.closeDodge.calmScale : 1));
        const base = Math.max(0, suit.rim * (1 - fx.tierPulse.dip * down) + fx.tierPulse.kick * up * up * calmK);
        replica.setRim(suitRim, base + (fx.suit.rim.relicFlash - base) * flash * flash);
      } else {
        tierRings.forEach((ring, i) => {
          ring.on += ((tier > i ? 1 : 0) - ring.on) * k;
          ring.mat.opacity = dg.rings.opacity * ring.on * (i === 2 ? breathe : 1);
          ring.mesh.visible = ring.on > 0.01;
        });
      }
      playerGlow.scale.setScalar(glow.floorSize);
      paintPlayer();

      // player
      const pl = s.player;
      const pp = interp.at('player', pl.pos, alpha, tmp);
      player.position.set(pp.x, 0, pp.z);
      playerYaw = turnToward(playerYaw, yawOf(pl.facing), 0.45);
      playerBody.rotation.y = playerYaw;
      // ground velocity, measured between sim steps (a jump such as a phase step or restart counts as none)
      if (s.time !== lastSim.time) {
        const span = s.time - lastSim.time;
        const dx = pl.pos.x - lastSim.x;
        const dz = pl.pos.z - lastSim.z;
        const ok = span > 0 && Math.hypot(dx, dz) <= SNAP_DIST;
        playerVel.x = ok ? dx / span : 0;
        playerVel.z = ok ? dz / span : 0;
        lastSim.x = pl.pos.x;
        lastSim.z = pl.pos.z;
        lastSim.time = s.time;
      }
      // the run is over: the rules have stopped, so the last measured velocity is stale. He stands.
      if (s.encounter.status === 'victory' || s.encounter.status === 'defeat') playerVel.x = playerVel.z = 0;
      if (animator && anim) {
        // the clips carry the dash lunge, the fall and the breathing: no capsule tilts
        playerBody.rotation.z = 0;
        playerBody.position.y = 0;
        const sp = anim.speeds(s);
        attackSpeedNow = sp.attackSpeed;
        animator.update(dt, { vel: playerVel, facing: pl.facing, speed: sp.runSpeed, dead: pl.hp <= 0, dashing: pl.dash.active > 0 });
      } else if (pl.hp <= 0) {
        playerBody.rotation.z = -Math.PI / 2 + 0.15;
        playerBody.position.y = 0.26;
      } else {
        playerBody.rotation.z = pl.dash.active > 0 ? -0.35 : 0;
        playerBody.position.y = Math.sin(t * 3) * 0.02;
      }
      // tier-up: a small, quick swell with the pulse
      playerBody.scale.setScalar(1 + fx.tierPulse.swell * up * up);
      // keep the pistons joined however the joints bend (after the clips have posed them)
      replica?.updatePistons();

      // close dodge: the world holds its pose for a blink; flashes still fade. The
      // interpolator keeps the enemies' last drawn positions, so they catch up smoothly after.
      if (holdWorld) {
        for (const v of views.values()) {
          v.flash = Math.max(0, v.flash - dt / fx.hitFlash.duration);
          setFlash(v);
        }
        return;
      }

      // enemies
      const alive = new Set<number>();
      for (const e of s.enemies) {
        if (e.state === 'dead') continue;
        alive.add(e.id);
        let v = views.get(e.id);
        if (v) v.flash = Math.max(0, v.flash - dt / fx.hitFlash.duration);
        if (!v || v.kind !== e.kind || v.dying > 0) {
          if (v) removeEnemy(e.id, v);
          v = buildEnemy(e);
          views.set(e.id, v);
        }
        updateEnemy(v, e, alpha, t);
        setFlash(v);
      }
      for (const [id, v] of views) {
        if (alive.has(id)) continue;
        // killed (its enemyDied event came): play the death pop, then go
        if (v.dying === 0 && died.has(id)) {
          v.dying = fx.hitFlash.deathDuration;
          v.relic = died.get(id) === true;
        }
        if (v.dying > 0 && updateDying(v, dt)) continue;
        removeEnemy(id, v);
      }
      died.clear();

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
      seams.dispose();
      for (const ring of tierRings) ring.mat.dispose();
      animator?.dispose();
      replica?.dispose();
      xray.dispose();
      playerGlowMat.dispose();
      for (const k of ENEMY_KIND_LIST) {
        hueMats[k].rim.dispose();
        hueMats[k].xray.dispose();
        hueMats[k].floor.dispose();
      }
      haloMat.dispose();
      floorGlowMat.dispose();
    },
  };
}
