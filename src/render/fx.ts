// Combat effects drawn in the 3D scene, driven by GameEvents and GameState:
// slash arcs, hit sparks, the phase-step trail, attack telegraphs on the deck
// and the jammers' aura rings. Reads state only; never changes it.
//
// The link and the relic (Milestone 1.5):
// - tier change: rings on the deck round the replica, spreading out on a tier-up
//   (as many rings as the new tier) and one dim ring closing in on a tier-down;
// - close dodge: pale after-images hang where the replica just was (not violet:
//   the dodge is the player's own doing);
// - the player's own moves (the slash, the phase-step trail) are drawn in
//   fx.json `player.hue`, a pale ice blue. Violet is kept for the relic and the
//   link to it (tier rings), so a violet shape in a fight always means the relic;
// - the relic acting has shapes nothing else uses, all in the relic's violet:
//   a cracked SHIELD SHARD curving round the replica on the attacker's side (guard),
//   a tapering LASH out to the enemy with a DIAMOND burst where it lands
//   (counter-strike), and a small GLYPH above the replica's head for both.
//   Its hits never get the player's round spark.
//
// Readability rule: each threat has its own SHAPE and MOTION, so it can be told
// apart with no colour at all:
// - lunge (rusher, elite): a wide arrow-tipped lane that fills up, chevrons marching forward;
//   its outline and arrow tip also show (dimmer) through pillars and bodies standing on it;
// - shot (shooter): a thin dashed line that narrows onto its target, then blinks;
// - jam (jammer, elite): a big dashed ring on the deck with ripples running inward.
import * as THREE from 'three';
import type { Content, EnemyKind, GameEvent, GameState, Vec2 } from '../rules/types';
import { PALETTE, type MaterialKit } from './materials';
import { rayLength } from './feel';

export interface FxLayer {
  group: THREE.Group;
  /** Starts the effects for this frame's events. Call every frame, even during a hit-stop. */
  handle(events: readonly GameEvent[], s: GameState): void;
  /**
   * Advances and places every effect. `dt`: visual seconds since last frame.
   * `enemyPos`: where an enemy is drawn this frame; `playerPos`: the replica.
   */
  /** `calm`: the "reduce flashing" setting; the aim line goes solid before a shot instead of blinking. */
  update(s: GameState, dt: number, enemyPos: (id: number) => THREE.Vector3 | undefined, playerPos: THREE.Vector3, calm?: boolean): void;
  dispose(): void;
}

const yawOf = (dir: Vec2) => Math.atan2(-dir.z, dir.x);

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

// One shader for the long thin floor shapes (x runs 0..1 along the length):
// uMode 0 = lunge lane, 1 = aim line, 2 = phase-step streak,
// 3 = lunge lane behind cover (outline and arrow tip only).
const LANE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uMode, uProgress, uAspect, uLength, uTime, uAlpha, uFlash, uCalm;
  varying vec2 vUv;
  void main() {
    float x = vUv.x;
    float y = abs(vUv.y - 0.5) * 2.0; // 0 on the centre line, 1 at the edge
    float a = 0.0;
    vec3 col = uColor;
    if (uMode < 0.5) {
      // lunge lane: outlined, arrow-tipped, filling from the enemy outward
      float head = min(0.9 / uAspect, 0.5);
      float tip = clamp((x - (1.0 - head)) / head, 0.0, 1.0);
      float halfW = 1.0 - tip;
      if (y > halfW) discard;
      float border = max(step(halfW - 0.16, y), step(x, 0.08 / uAspect));
      float filled = step(x, uProgress);
      float chev = step(0.5, fract((x * uAspect + y * 0.5) * 1.4 - uTime * 3.5));
      a = border + (1.0 - border) * (filled * (0.5 + 0.4 * chev) + (1.0 - filled) * (0.18 + 0.2 * chev));
      a = mix(a, 1.0, uFlash * 0.5);
      col = mix(uColor, vec3(1.0), 0.4 + 0.4 * border + 0.2 * uFlash);
    } else if (uMode < 1.5) {
      // aim line: dashes running toward the target; solid and blinking just before the shot
      float core = 1.0 - smoothstep(0.3, 1.0, y);
      float dash = step(0.42, fract(x * uLength * 1.6 - uTime * 5.0));
      float late = smoothstep(0.75, 0.85, uProgress);
      float blink = mix(1.0, 0.55 + 0.45 * sin(uTime * 55.0), late * (1.0 - uCalm));
      a = core * (0.3 + 0.7 * uProgress) * mix(dash, 1.0, max(late, uFlash)) * blink;
      a = mix(a, core, uFlash);
      col = mix(uColor, vec3(1.0), 0.3 + 0.5 * late + 0.2 * uFlash);
    } else if (uMode > 2.5) {
      // lunge lane where cover hides it: just the outline and a solid arrow tip
      float head = min(0.9 / uAspect, 0.5);
      float tip = clamp((x - (1.0 - head)) / head, 0.0, 1.0);
      float halfW = 1.0 - tip;
      if (y > halfW) discard;
      float border = max(step(halfW - 0.16, y), step(x, 0.08 / uAspect));
      float reached = step(1.0 - head, uProgress); // the tip fills last, as on the open deck
      a = max(border, step(0.001, tip) * (0.45 + 0.4 * reached));
      a = mix(a, 1.0, uFlash * 0.5);
      // not across the enemy's own body, which stands on the first half-width of the lane
      a *= smoothstep(0.55 / uAspect, 0.8 / uAspect, x);
      col = mix(uColor, vec3(1.0), 0.7);
    } else {
      // phase streak: soft-edged, brightest where the replica arrives
      a = (1.0 - y * y) * (0.25 + 0.75 * x);
    }
    gl_FragColor = vec4(col, a * uAlpha);
  }`;

const AURA_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime, uAlpha, uInside, uPulseHz;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;
    float ang = atan(p.y, p.x);
    float edge = smoothstep(0.94, 0.955, r) * (1.0 - smoothstep(0.985, 1.0, r));
    float dash = step(0.4, fract(ang / 6.2831853 * 30.0 + uTime * 0.15));
    // ripples run inward: the ring is pulling the link out of the replica
    float ripple = pow(fract(r * 2.5 + uTime * 0.5), 7.0) * smoothstep(0.12, 0.45, r);
    float pulse = 0.72 + 0.28 * sin(uTime * 6.2831853 * uPulseHz);
    float a = edge * (0.35 + 0.65 * dash) * pulse + 0.035 + 0.06 * uInside + ripple * (0.14 + 0.3 * uInside) * pulse;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), edge * 0.25), a * uAlpha);
  }`;

// The slash: a crescent (thick in the middle, pointed at both ends) whose bright
// head sweeps across the arc and leaves a fading trail.
const SLASH_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uProgress, uDir, uHeavy;
  varying vec2 vUv;
  void main() {
    float t = uDir > 0.0 ? vUv.x : 1.0 - vUv.x; // 0 where the swing starts
    float w = pow(sin(3.14159265 * vUv.x), 0.7);
    float r = vUv.y;                             // 0 inner edge, 1 outer edge
    float inner = 1.0 - w * (0.55 + 0.25 * uHeavy);
    float body = smoothstep(inner, inner + 0.3, r) * (1.0 - smoothstep(0.93, 1.0, r));
    float core = smoothstep(0.62, 0.86, r) * (1.0 - smoothstep(0.9, 0.99, r));
    float head = uProgress * 2.2;                // the blade passes the far end before half-life
    float swept = 1.0 - smoothstep(head - 0.06, head, t);
    float trail = swept * mix(0.3, 1.0, smoothstep(head - 1.1, head, t));
    float fade = 1.0 - uProgress * uProgress;
    float a = (body * 0.7 + core * 0.9) * trail * fade;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), core * (0.55 + 0.3 * uHeavy)), a);
  }`;

// The relic's guard: a shard of shield, curved round the replica (x: across, y: up).
// It pops in, cracks run out from where the blow landed, then it breaks up and fades.
const SHARD_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uT, uAlpha, uCalm;
  varying vec2 vUv;
  float hash(float n) { return fract(sin(n * 91.7) * 43758.5453); }
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    p.x -= 0.14 * p.y; // leaning: a broken-off shard, not a neat badge
    // straight sides, pointed top and bottom
    float halfW = min(1.0, (1.0 - abs(p.y)) / 0.42) * 0.9;
    float d = halfW - abs(p.x);
    if (d < 0.0) discard;
    float edge = 1.0 - smoothstep(0.0, 0.13, d);
    // cut faces, each its own tone, with a bright seam between
    float f = (p.x + 1.0) * 1.6 + p.y * 0.7;
    float tone = 0.45 + 0.55 * hash(floor(f) + 3.0);
    float seam = 1.0 - smoothstep(0.0, 0.05, abs(fract(f) - 0.5) - 0.44 + 0.05);
    // cracks: jagged spokes from where the blow landed, spreading, then opening into gaps
    vec2 q = p - vec2(0.0, -0.12);
    float r = length(q);
    float spoke = abs(sin(atan(q.y, q.x) * 2.5 + 0.7 * sin(r * 6.0 + 1.0))) * r / 2.5;
    float reach = smoothstep(0.08, 0.42, uT) * 1.9;
    float open = smoothstep(0.42, 1.0, uT);
    float crack = (1.0 - smoothstep(0.012, 0.045, spoke)) * step(r, reach);
    float gap = (1.0 - smoothstep(0.02 + 0.1 * open, 0.05 + 0.16 * open, spoke)) * step(r, reach) * step(0.001, open);
    float pop = smoothstep(0.0, 0.09, uT);
    float flash = (1.0 - smoothstep(0.0, 0.22, uT)) * (1.0 - 0.75 * uCalm);
    float fade = 1.0 - smoothstep(0.5, 1.0, uT);
    float a = (0.2 * tone + 0.85 * edge + 0.3 * seam + crack * (1.0 - open) + 0.45 * flash) * pop * fade * (1.0 - gap);
    vec3 col = mix(uColor, vec3(1.0), clamp(edge * 0.4 + crack * 0.9 * (1.0 - open) + flash * 0.6, 0.0, 1.0));
    gl_FragColor = vec4(col, a * uAlpha);
  }`;

// The relic's counter-strike: a lash thrown from the replica to its target
// (x runs 0..1 along it). Thick at the body, a point at the target; it bows out
// to one side as it flies, snaps straight as it lands, then lets go from the body end.
const LASH_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uT, uExtend, uSide, uAlpha, uCalm;
  varying vec2 vUv;
  void main() {
    float x = vUv.x;
    float y = (vUv.y - 0.5) * 2.0;
    float head = clamp(uT / uExtend, 0.0, 1.0);
    float after = clamp((uT - uExtend) / (1.0 - uExtend), 0.0, 1.0);
    float bow = sin(x * 3.14159265) * 0.55 * uSide * (1.0 - smoothstep(0.0, 0.5, after));
    bow += sin(x * 19.0 + uSide * 2.0) * 0.07 * (1.0 - x);
    float d = abs(y - bow);
    float w = mix(0.34, 0.07, x);
    float core = 1.0 - smoothstep(w * 0.25, w * 0.6, d);
    float halo = 1.0 - smoothstep(w * 0.5, w * 2.2, d);
    float drawn = step(x, head);
    float tail = smoothstep(after * 1.25 - 0.25, after * 1.25, x);
    float fade = 1.0 - after * after;
    float a = (core + 0.4 * halo) * drawn * tail * fade;
    // "reduce flashing": the lash keeps its shape and colour, without the white-hot core
    gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.75 * (1.0 - 0.8 * uCalm)), a * uAlpha * (1.0 - 0.35 * uCalm));
  }`;

/**
 * The relic's mark: an open-topped diamond with a dot inside and one above. Its
 * own strokes are pale violet with a dark edge baked in, so it reads on the
 * dark deck and on a pale pillar alike. Says nothing about what the relic is.
 */
function makeGlyphTexture(hue: THREE.Color, size = 64): THREE.Texture {
  const data = new Uint8Array(size * size * 4);
  const stroke = hue.clone().lerp(new THREE.Color('#ffffff'), 0.45);
  const aa = 2.5 / size;
  const cover = (dist: number) => THREE.MathUtils.clamp(0.5 - dist / aa, 0, 1);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = ((i + 0.5) / size - 0.5) * 2;
      const y = ((j + 0.5) / size - 0.5) * 2 + 0.12; // y up; the mark sits a little low to leave room for the top dot
      // signed distances (negative inside) to each part
      const diamond = Math.abs((Math.abs(x) + Math.abs(y)) / Math.SQRT2 - 0.42) - 0.065;
      const opening = 0.36 - y; // the top point is left open
      const ring = Math.max(diamond, -opening);
      const dot = Math.hypot(x, y) - 0.15;
      const top = Math.hypot(x, y - 0.74) - 0.1;
      const dist = Math.min(ring, dot, top);
      const ink = cover(dist);
      const halo = cover(dist - 0.09) * 0.8;
      const a = Math.max(ink, halo);
      data.set([Math.round(stroke.r * 255 * ink), Math.round(stroke.g * 255 * ink), Math.round(stroke.b * 255 * ink), Math.round(a * 255)], (j * size + i) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false } as const;

interface Slash {
  pivot: THREE.Group;
  mat: THREE.ShaderMaterial;
  age: number;
  life: number;
}
interface Spark {
  sprite: THREE.Sprite;
  ring: THREE.Mesh;
  age: number;
  life: number;
  size: number;
  /** the relic's burst (violet, a diamond on the deck), not the player's round spark */
  relic: boolean;
}
/** A ring on the deck round the replica: tier change, refused phase step, close dodge. */
interface Pulse {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  /** negative while waiting its turn (staggered rings) */
  age: number;
  life: number;
  from: number;
  to: number;
  opacity: number;
  /** 'out': spreads and fades; 'in': closes in, fading in then out */
  dir: 'out' | 'in';
}
interface Echo {
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  opacity: number;
}
interface Guard {
  /** follows the replica, turned toward the attacker */
  group: THREE.Group;
  shard: THREE.ShaderMaterial;
  cover: THREE.ShaderMaterial;
  arc: THREE.MeshBasicMaterial;
  flash: THREE.Sprite;
  age: number;
}
interface Lash {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  age: number;
}
interface Trail {
  group: THREE.Group;
  ghosts: THREE.MeshBasicMaterial[];
  streak: THREE.ShaderMaterial;
  age: number;
}
interface Telegraph {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  /** lunge lanes only: the same lane drawn only where cover hides it */
  coverMat?: THREE.ShaderMaterial;
  mode: 'lunge' | 'aim';
  /** full windup length, from the telegraph event */
  duration: number;
  /** seconds since the windup ended (fading out); -1 while winding up */
  after: number;
  /** lunge lanes stay where the windup began */
  origin: Vec2;
  dir: Vec2;
  length: number;
}
interface Aura {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  fade: number;
  inside: number;
}

export function createFxLayer(kit: MaterialKit, c: Content): FxLayer {
  const fx = c.fx;
  const group = new THREE.Group();
  group.name = 'fx';
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(o: T): T => {
    disposables.push(o);
    return o;
  };
  let time = 0;
  const hueColor = {} as Record<EnemyKind, THREE.Color>;
  for (const k of Object.keys(fx.enemyHues) as EnemyKind[]) hueColor[k] = new THREE.Color(fx.enemyHues[k]);
  const violet = new THREE.Color(PALETTE.violet);
  const relicHue = new THREE.Color(fx.relic.hue);
  const playerHue = new THREE.Color(fx.player.hue);
  const dodgeHue = new THREE.Color(fx.closeDodge.hue);
  const denyHue = new THREE.Color(PALETTE.steel);
  const kindOf = new Map<number, EnemyKind>();

  // ---- shared geometry ---------------------------------------------------------
  /** flat on the deck: x 0..1 along its length, z -0.5..0.5 across */
  const laneGeo = keep(new THREE.PlaneGeometry(1, 1));
  laneGeo.rotateX(-Math.PI / 2);
  laneGeo.translate(0.5, 0, 0);
  /** flat on the deck, 2 x 2, centred: scale by the radius */
  const discGeo = keep(new THREE.PlaneGeometry(2, 2));
  discGeo.rotateX(-Math.PI / 2);
  const ringGeo = keep(new THREE.RingGeometry(0.82, 1, 40));
  ringGeo.rotateX(-Math.PI / 2);

  const laneMat = (mode: number, color: THREE.Color) =>
    keep(
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: color.clone() },
          uMode: { value: mode },
          uProgress: { value: 0 },
          uAspect: { value: 1 },
          uLength: { value: 1 },
          uTime: { value: 0 },
          uAlpha: { value: 1 },
          uFlash: { value: 0 },
          uCalm: { value: 0 },
        },
        vertexShader: VERT,
        fragmentShader: LANE_FRAG,
        side: THREE.DoubleSide,
        ...additive,
      }),
    );

  // ---- slash arcs ----------------------------------------------------------------
  const arc = c.weapons.arcCutter;
  const half = THREE.MathUtils.degToRad(arc.arcDeg) / 2;
  const slashGeo = keep(new THREE.BufferGeometry());
  {
    const N = 40;
    const rIn = Math.min(fx.slash.innerRadius, arc.range * 0.8);
    const rOut = arc.range + fx.slash.overreach;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      const a = -half + (i / N) * half * 2;
      pos.push(Math.cos(a) * rIn, 0, Math.sin(a) * rIn, Math.cos(a) * rOut, 0, Math.sin(a) * rOut);
      uv.push(i / N, 0, i / N, 1);
      if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    slashGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    slashGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    slashGeo.setIndex(idx);
  }
  const slashes: Slash[] = [];
  const spawnSlash = (pos: Vec2, facing: Vec2, step: 1 | 2 | 3): void => {
    let sl = slashes.find((x) => x.age >= x.life);
    if (!sl) {
      const mat = keep(
        new THREE.ShaderMaterial({
          uniforms: { uColor: { value: playerHue.clone() }, uProgress: { value: 0 }, uDir: { value: 1 }, uHeavy: { value: 0 } },
          vertexShader: VERT,
          fragmentShader: SLASH_FRAG,
          side: THREE.DoubleSide,
          depthTest: false, // the cut always reads, even across the enemy it lands on
          ...additive,
        }),
      );
      const pivot = new THREE.Group();
      const mesh = new THREE.Mesh(slashGeo, mat);
      mesh.renderOrder = 5;
      pivot.add(mesh);
      group.add(pivot);
      sl = { pivot, mat, age: 0, life: 1 };
      slashes.push(sl);
    }
    const heavy = step === 3;
    sl.age = 0;
    sl.life = heavy ? fx.slash.heavyLife : fx.slash.life;
    sl.pivot.visible = true;
    sl.pivot.position.set(pos.x, fx.slash.height, pos.z);
    sl.pivot.rotation.y = yawOf(facing);
    sl.pivot.scale.setScalar(heavy ? fx.slash.heavyScale : 1);
    // hits 1 and 2 cut on opposite diagonals; hit 3 is a big flat sweep
    sl.pivot.children[0].rotation.x = step === 1 ? fx.slash.tilt : step === 2 ? -fx.slash.tilt : 0;
    sl.mat.uniforms.uDir.value = step === 2 ? -1 : 1;
    sl.mat.uniforms.uHeavy.value = heavy ? 1 : 0;
    sl.mat.uniforms.uProgress.value = 0;
  };

  // ---- hit sparks and death bursts --------------------------------------------------
  /** the relic's burst on the deck: four straight sides, drawn as a diamond on screen */
  const diamondGeo = keep(new THREE.RingGeometry(0.74, 1, 4, 1));
  diamondGeo.rotateX(-Math.PI / 2);
  const sparks: Spark[] = [];
  const spawnSpark = (pos: Vec2, color: THREE.Color, size: number, relic = false): void => {
    let sp = sparks.find((x) => x.age >= x.life && x.relic === relic);
    if (!sp) {
      const sprite = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: kit.glowTex, ...additive })));
      const ring = new THREE.Mesh(relic ? diamondGeo : ringGeo, keep(new THREE.MeshBasicMaterial({ ...additive, side: THREE.DoubleSide })));
      ring.renderOrder = 4;
      group.add(sprite, ring);
      sp = { sprite, ring, age: 0, life: 1, size: 1, relic };
      sparks.push(sp);
    }
    sp.age = 0;
    sp.life = relic ? fx.relic.spark.life : fx.spark.life;
    sp.size = size;
    sp.sprite.visible = sp.ring.visible = true;
    sp.sprite.position.set(pos.x, 0.7, pos.z);
    sp.ring.position.set(pos.x, 0.05, pos.z);
    (sp.sprite.material as THREE.SpriteMaterial).color.copy(color).lerp(new THREE.Color('#ffffff'), 0.6);
    (sp.ring.material as THREE.MeshBasicMaterial).color.copy(color).lerp(new THREE.Color('#ffffff'), 0.3);
  };

  // ---- phase-step trail ---------------------------------------------------------------
  const ghostBody = keep(new THREE.CapsuleGeometry(0.26, 0.5, 4, 10));
  const ghostHead = keep(new THREE.SphereGeometry(0.22, 12, 10));
  const trails: Trail[] = [];
  const spawnTrail = (from: Vec2, to: Vec2): void => {
    let tr = trails.find((x) => x.age >= fx.phaseTrail.life);
    if (!tr) {
      const g = new THREE.Group();
      const ghosts: THREE.MeshBasicMaterial[] = [];
      for (let i = 0; i < fx.phaseTrail.ghosts; i++) {
        const m = keep(new THREE.MeshBasicMaterial({ color: playerHue, ...additive }));
        const body = new THREE.Mesh(ghostBody, m);
        body.position.y = 0.52;
        const head = new THREE.Mesh(ghostHead, m);
        head.position.y = 1.26;
        const ghost = new THREE.Group();
        ghost.add(body, head);
        g.add(ghost);
        ghosts.push(m);
      }
      const streak = laneMat(2, playerHue);
      const lane = new THREE.Mesh(laneGeo, streak);
      lane.name = 'streak';
      lane.renderOrder = 3;
      g.add(lane);
      group.add(g);
      tr = { group: g, ghosts, streak, age: 0 };
      trails.push(tr);
    }
    tr.age = 0;
    tr.group.visible = true;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dz);
    const n = tr.ghosts.length;
    for (let i = 0; i < n; i++) {
      const k = i / n; // the last ghost stops short of where the replica now stands
      tr.group.children[i].position.set(from.x + dx * k, 0, from.z + dz * k);
    }
    const lane = tr.group.getObjectByName('streak')!;
    lane.position.set(from.x, 0.035, from.z);
    lane.rotation.y = len > 1e-6 ? yawOf({ x: dx / len, z: dz / len }) : 0;
    lane.scale.set(Math.max(len, 0.01), 1, fx.phaseTrail.streakWidth);
  };

  // ---- rings round the replica: tier beats, the refused phase step, the close dodge ------------
  const pulses: Pulse[] = [];
  const spawnPulse = (color: THREE.Color, o: Omit<Pulse, 'mesh' | 'mat' | 'age'> & { delay?: number }): void => {
    let pu = pulses.find((x) => x.age >= x.life);
    if (!pu) {
      const mat = keep(new THREE.MeshBasicMaterial({ ...additive, side: THREE.DoubleSide }));
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.renderOrder = 3;
      group.add(mesh);
      pu = { mesh, mat, age: 0, life: 1, from: 0, to: 1, opacity: 1, dir: 'out' };
      pulses.push(pu);
    }
    pu.mat.color.copy(color);
    pu.mat.opacity = 0;
    pu.mesh.visible = false;
    pu.age = -(o.delay ?? 0);
    pu.life = o.life;
    pu.from = o.from;
    pu.to = o.to;
    pu.opacity = o.opacity;
    pu.dir = o.dir;
  };
  const tp = fx.tierPulse;
  const tierUpPulse = (tier: 1 | 2 | 3): void => {
    // one ring per tier reached, so the beat itself says how deep you are
    for (let i = 0; i < tier; i++) {
      spawnPulse(violet, { life: tp.upLife, from: 0.35, to: tp.radius[tier - 1] * (1 - 0.18 * i), opacity: tp.upOpacity * (1 - 0.2 * i), dir: 'out', delay: i * tp.stagger });
    }
  };
  const tierDownPulse = (tier: 0 | 1 | 2): void => {
    spawnPulse(violet, { life: tp.downLife, from: tp.radius[tier], to: 0.45, opacity: tp.downOpacity, dir: 'in' });
  };

  // ---- close dodge: pale after-images of where the replica just was -----------------------------
  const cd = fx.closeDodge;
  /** where the replica was drawn over the last moments (fx clock) */
  const history: { t: number; x: number; z: number }[] = [];
  const echoes: Echo[] = [];
  const spawnEchoes = (now: Vec2): void => {
    spawnPulse(dodgeHue, { life: cd.ring.life, from: cd.ring.from, to: cd.ring.to, opacity: cd.ring.opacity, dir: 'out' });
    let lastX = now.x;
    let lastZ = now.z;
    for (let i = 0; i < cd.echoes; i++) {
      const back = (cd.echoSpan * (i + 1)) / cd.echoes;
      // the newest sample at least `back` seconds old
      let at: { x: number; z: number } | undefined;
      for (let h = history.length - 1; h >= 0; h--) {
        if (time - history[h].t >= back) {
          at = history[h];
          break;
        }
      }
      // none on top of the replica or of each other: its pose stays clear
      if (!at || Math.hypot(at.x - lastX, at.z - lastZ) < 0.3) continue;
      lastX = at.x;
      lastZ = at.z;
      let ec = echoes.find((x) => x.age >= x.life);
      if (!ec) {
        const mat = keep(new THREE.MeshBasicMaterial({ color: dodgeHue, ...additive }));
        const body = new THREE.Mesh(ghostBody, mat);
        body.position.y = 0.52;
        const head = new THREE.Mesh(ghostHead, mat);
        head.position.y = 1.26;
        const g = new THREE.Group();
        g.add(body, head);
        group.add(g);
        ec = { group: g, mat, age: 0, life: 1, opacity: 1 };
        echoes.push(ec);
      }
      const k = i / cd.echoes;
      ec.age = 0;
      // the nearest image lingers longest, as if time were dragging behind the replica
      ec.life = cd.life * (1 - 0.5 * k);
      ec.opacity = cd.echoOpacity * (1 - 0.5 * k);
      ec.group.visible = true;
      ec.group.position.set(at.x, 0, at.z);
    }
  };

  // ---- the relic: glyph, shield shard, lash ---------------------------------------------------
  const rl = fx.relic;
  const glyphTex = keep(makeGlyphTexture(relicHue));
  const glyphMat = keep(new THREE.SpriteMaterial({ map: glyphTex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  const glyph = new THREE.Sprite(glyphMat);
  glyph.renderOrder = 20;
  glyph.visible = false;
  const glyphGlowMat = keep(new THREE.SpriteMaterial({ map: kit.glowTex, color: relicHue, depthTest: false, ...additive }));
  const glyphGlow = new THREE.Sprite(glyphGlowMat);
  glyphGlow.renderOrder = 19;
  glyphGlow.visible = false;
  group.add(glyphGlow, glyph);
  let glyphAge = Infinity;
  const showGlyph = (): void => {
    glyphAge = 0;
  };

  const halfArc = THREE.MathUtils.degToRad(rl.guard.arcDeg) / 2;
  // an open slice of a cylinder, centred on local +x (the attacker's side), radius 1, height 1
  const shardGeo = keep(new THREE.CylinderGeometry(1, 1, 1, 20, 1, true, Math.PI / 2 - halfArc, halfArc * 2));
  const guardArcGeo = keep(new THREE.RingGeometry(0.93, 1.07, 20, 1, -halfArc, halfArc * 2));
  guardArcGeo.rotateX(-Math.PI / 2);
  const shardMat = (cover: boolean) =>
    keep(
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: relicHue.clone() }, uT: { value: 0 }, uAlpha: { value: 1 }, uCalm: { value: 0 } },
        vertexShader: VERT,
        fragmentShader: SHARD_FRAG,
        side: THREE.DoubleSide,
        // the second pass draws only where something stands in front, dimmer: a guard is never hidden
        ...(cover ? { depthFunc: THREE.GreaterDepth } : {}),
        ...additive,
      }),
    );
  const guards: Guard[] = [];
  const spawnGuard = (pos: Vec2, from: Vec2, facing: Vec2): void => {
    let gd = guards.find((x) => x.age >= rl.guard.life);
    if (!gd) {
      const g = new THREE.Group();
      const shard = shardMat(false);
      const cover = shardMat(true);
      for (const m of [shard, cover]) {
        const mesh = new THREE.Mesh(shardGeo, m);
        mesh.scale.set(rl.guard.distance, rl.guard.height, rl.guard.distance);
        mesh.position.y = rl.guard.height / 2 + 0.06;
        mesh.renderOrder = m === cover ? 12 : 6;
        g.add(mesh);
      }
      const arc = keep(new THREE.MeshBasicMaterial({ color: relicHue, ...additive, side: THREE.DoubleSide }));
      const arcMesh = new THREE.Mesh(guardArcGeo, arc);
      arcMesh.scale.setScalar(rl.guard.distance);
      arcMesh.position.y = 0.04;
      arcMesh.renderOrder = 4;
      const flash = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: kit.glowTex, ...additive })));
      flash.material.color.copy(relicHue).lerp(new THREE.Color('#ffffff'), 0.5);
      flash.position.set(rl.guard.distance, rl.guard.height * 0.5, 0);
      g.add(arcMesh, flash);
      group.add(g);
      gd = { group: g, shard, cover, arc, flash, age: 0 };
      guards.push(gd);
    }
    gd.age = 0;
    gd.group.visible = true;
    gd.group.position.set(pos.x, 0, pos.z);
    // toward where the blow came from; with no known direction, the way the replica faces
    const dx = from.x - pos.x;
    const dz = from.z - pos.z;
    const len = Math.hypot(dx, dz);
    gd.group.rotation.y = yawOf(len > 1e-4 ? { x: dx / len, z: dz / len } : facing);
  };

  const lashes: Lash[] = [];
  let lashSide = 1;
  const spawnLash = (from: Vec2, to: Vec2): void => {
    let la = lashes.find((x) => x.age >= rl.counter.life);
    if (!la) {
      const mat = keep(
        new THREE.ShaderMaterial({
          uniforms: { uColor: { value: relicHue.clone() }, uT: { value: 0 }, uExtend: { value: rl.counter.extend }, uSide: { value: 1 }, uAlpha: { value: 1 }, uCalm: { value: 0 } },
          vertexShader: VERT,
          fragmentShader: LASH_FRAG,
          side: THREE.DoubleSide,
          depthTest: false, // the strike always reads, as the player's cut does
          ...additive,
        }),
      );
      const mesh = new THREE.Mesh(laneGeo, mat);
      mesh.renderOrder = 6;
      group.add(mesh);
      la = { mesh, mat, age: 0 };
      lashes.push(la);
    }
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dz);
    la.age = 0;
    la.mesh.visible = true;
    la.mesh.position.set(from.x, rl.counter.height, from.z);
    la.mesh.rotation.y = len > 1e-6 ? yawOf({ x: dx / len, z: dz / len }) : 0;
    la.mesh.scale.set(Math.max(len, 0.3), 1, rl.counter.width);
    lashSide = -lashSide;
    la.mat.uniforms.uSide.value = lashSide;
    la.mat.uniforms.uT.value = 0;
  };

  // ---- telegraphs -------------------------------------------------------------------------
  const durations = new Map<number, number>();
  const telegraphs = new Map<number, Telegraph>();
  const lanePool: Record<'lunge' | 'aim', THREE.Mesh[]> = { lunge: [], aim: [] };
  const takeLane = (mode: 'lunge' | 'aim', color: THREE.Color): THREE.Mesh => {
    let mesh = lanePool[mode].pop();
    if (!mesh) {
      mesh = new THREE.Mesh(laneGeo, laneMat(mode === 'lunge' ? 0 : 1, color));
      mesh.renderOrder = 2;
      if (mode === 'lunge') {
        // second pass, drawn only where a pillar or a body is in front of the lane:
        // a charge is never hidden by cover. Normal blending, so it reads on pale pillars too.
        const cm = laneMat(3, color);
        cm.depthFunc = THREE.GreaterDepth;
        cm.blending = THREE.NormalBlending;
        const cover = new THREE.Mesh(laneGeo, cm);
        cover.name = 'cover';
        cover.renderOrder = 11; // after the enemies' own see-through silhouettes
        mesh.add(cover);
      }
      group.add(mesh);
    }
    mesh.visible = true;
    (mesh.material as THREE.ShaderMaterial).uniforms.uColor.value.copy(color);
    const cover = mesh.children[0] as THREE.Mesh | undefined;
    if (cover) (cover.material as THREE.ShaderMaterial).uniforms.uColor.value.copy(color);
    return mesh;
  };
  const dropTelegraph = (id: number, tg: Telegraph): void => {
    tg.mesh.visible = false;
    lanePool[tg.mode].push(tg.mesh);
    telegraphs.delete(id);
  };

  // ---- jammer auras -------------------------------------------------------------------------
  const auras = new Map<number, Aura>();
  const auraPool: THREE.Mesh[] = [];
  const takeAura = (color: THREE.Color): Aura => {
    let mesh = auraPool.pop();
    if (!mesh) {
      const mat = keep(
        new THREE.ShaderMaterial({
          uniforms: {
            uColor: { value: color.clone() },
            uTime: { value: 0 },
            uAlpha: { value: 0 },
            uInside: { value: 0 },
            uPulseHz: { value: fx.aura.pulseHz },
          },
          vertexShader: VERT,
          fragmentShader: AURA_FRAG,
          side: THREE.DoubleSide,
          ...additive,
        }),
      );
      mesh = new THREE.Mesh(discGeo, mat);
      mesh.renderOrder = 2;
      group.add(mesh);
    }
    mesh.visible = true;
    const mat = mesh.material as THREE.ShaderMaterial;
    mat.uniforms.uColor.value.copy(color);
    return { mesh, mat, fade: 0, inside: 0 };
  };

  const approach = (v: number, target: number, rate: number, dt: number) => v + (target - v) * Math.min(1, rate * dt);

  return {
    group,
    handle(events, s) {
      for (const e of s.enemies) kindOf.set(e.id, e.kind);
      let tierBeat: Extract<GameEvent, { type: 'tierUp' | 'tierDown' }> | null = null;
      for (const ev of events) {
        switch (ev.type) {
          case 'swing':
            spawnSlash(s.player.pos, s.player.facing, ev.step);
            break;
          case 'hit':
            // the relic's strike lands as its own violet diamond, never the player's spark
            if (ev.relic) spawnSpark(ev.pos, relicHue, rl.spark.size, true);
            else spawnSpark(ev.pos, hueColor[kindOf.get(ev.targetId) ?? 'rusher'], fx.spark.size);
            break;
          case 'enemyDied':
            if (ev.relic) spawnSpark(ev.pos, relicHue, rl.spark.killSize, true);
            else spawnSpark(ev.pos, hueColor[ev.kind], fx.spark.killSize);
            kindOf.delete(ev.id);
            break;
          case 'tierUp':
          case 'tierDown':
            // a jump across several tiers in one frame gets one beat, for where it ended
            tierBeat = ev;
            break;
          case 'phaseDenied':
            // the "no": a small grey ring that shuts on the replica
            spawnPulse(denyHue, { life: tp.denyLife, from: tp.deny.from, to: tp.deny.to, opacity: tp.deny.opacity, dir: 'in' });
            break;
          case 'closeDodge':
            spawnEchoes(ev.pos);
            break;
          case 'relicGuard':
            spawnGuard(ev.pos, ev.from, s.player.facing);
            showGlyph();
            break;
          case 'relicCounter':
            spawnLash(ev.from, ev.to);
            showGlyph();
            break;
          case 'phase':
            spawnTrail(ev.from, ev.to);
            break;
          case 'telegraph':
            durations.set(ev.id, ev.duration);
            break;
        }
      }
      const beat = tierBeat as Extract<GameEvent, { type: 'tierUp' | 'tierDown' }> | null;
      if (beat?.type === 'tierUp') tierUpPulse(beat.tier);
      else if (beat?.type === 'tierDown' && s.encounter.status !== 'intro' && s.encounter.status !== 'cleared') tierDownPulse(beat.tier);
    },
    update(s, dt, enemyPos, playerPos, calm = false) {
      time += dt;

      for (const sl of slashes) {
        if (sl.age >= sl.life) continue;
        sl.age += dt;
        sl.pivot.visible = sl.age < sl.life;
        sl.mat.uniforms.uProgress.value = Math.min(1, sl.age / sl.life);
      }

      /** the relic's bright peaks with "reduce flashing" on: its shapes stay, the glare drops */
      const relicK = calm ? rl.calmScale : 1;
      for (const sp of sparks) {
        if (sp.age >= sp.life) continue;
        sp.age += dt;
        const k = Math.min(1, sp.age / sp.life);
        sp.sprite.visible = sp.ring.visible = k < 1;
        const out = 1 - (1 - k) * (1 - k);
        sp.sprite.scale.setScalar(sp.size * (0.9 - 0.5 * k));
        (sp.sprite.material as THREE.SpriteMaterial).opacity = (1 - k) * (1 - k) * (sp.relic ? relicK : 1);
        sp.ring.scale.setScalar(sp.size * 0.5 * (0.25 + 0.75 * out));
        (sp.ring.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k) * (sp.relic ? relicK : 1);
      }

      // rings round the replica
      const calmK = calm ? tp.calmScale : 1;
      for (const pu of pulses) {
        if (pu.age >= pu.life) continue;
        pu.age += dt;
        const k = THREE.MathUtils.clamp(pu.age / pu.life, 0, 1);
        pu.mesh.visible = pu.age > 0 && k < 1;
        pu.mesh.position.set(playerPos.x, 0.03, playerPos.z);
        if (pu.dir === 'out') {
          pu.mesh.scale.setScalar(pu.from + (pu.to - pu.from) * (1 - (1 - k) * (1 - k)));
          pu.mat.opacity = pu.opacity * (1 - k) * (1 - k) * calmK;
        } else {
          pu.mesh.scale.setScalar(pu.from + (pu.to - pu.from) * k * k);
          pu.mat.opacity = pu.opacity * Math.sin(Math.PI * Math.sqrt(k)) * calmK;
        }
      }

      // close dodge: remember where the replica has been; the after-images fade one by one
      if (dt > 0) {
        history.push({ t: time, x: playerPos.x, z: playerPos.z });
        while (history.length > 0 && time - history[0].t > cd.echoSpan + 0.2) history.shift();
      }
      for (const ec of echoes) {
        if (ec.age >= ec.life) continue;
        ec.age += dt;
        const k = Math.min(1, ec.age / ec.life);
        ec.group.visible = k < 1;
        ec.mat.opacity = ec.opacity * (1 - k) * (calm ? cd.calmScale : 1);
      }

      // the relic's glyph: above the replica's head, following it
      if (glyphAge < rl.glyph.life) {
        glyphAge += dt;
        const left = rl.glyph.life - glyphAge;
        const show = left > 0;
        glyph.visible = glyphGlow.visible = show;
        // lands with a small overshoot, holds, fades at the end
        const pop = 1 + rl.glyph.pop * Math.pow(Math.max(0, 1 - glyphAge / rl.glyph.popTime), 2);
        const a = rl.glyph.fade > 0 ? Math.min(1, left / rl.glyph.fade) : 1;
        glyph.position.set(playerPos.x, rl.glyph.height, playerPos.z);
        glyphGlow.position.copy(glyph.position);
        glyph.scale.setScalar(rl.glyph.size * pop);
        glyphGlow.scale.setScalar(rl.glyph.size * rl.glyph.glowScale);
        glyphMat.opacity = Math.max(0, a);
        glyphGlowMat.opacity = Math.max(0, a) * rl.glyph.glowOpacity * relicK;
      }

      // the shield shard: stays between the replica and where the blow came from
      for (const gd of guards) {
        if (gd.age >= rl.guard.life) continue;
        gd.age += dt;
        const k = Math.min(1, gd.age / rl.guard.life);
        gd.group.visible = k < 1;
        gd.group.position.set(playerPos.x, 0, playerPos.z);
        for (const m of [gd.shard, gd.cover]) {
          m.uniforms.uT.value = k;
          m.uniforms.uCalm.value = calm ? 1 : 0;
        }
        gd.cover.uniforms.uAlpha.value = rl.guard.coverOpacity;
        gd.arc.opacity = 0.85 * (1 - k) * (1 - k);
        const fk = Math.min(1, k / 0.35);
        gd.flash.scale.setScalar(1.7 - 0.9 * fk);
        gd.flash.material.opacity = (1 - fk) * (1 - fk) * relicK;
      }

      for (const la of lashes) {
        if (la.age >= rl.counter.life) continue;
        la.age += dt;
        const k = Math.min(1, la.age / rl.counter.life);
        la.mesh.visible = k < 1;
        la.mat.uniforms.uT.value = k;
        la.mat.uniforms.uCalm.value = calm ? 1 : 0;
      }

      for (const tr of trails) {
        if (tr.age >= fx.phaseTrail.life) continue;
        tr.age += dt;
        const k = Math.min(1, tr.age / fx.phaseTrail.life);
        tr.group.visible = k < 1;
        const n = tr.ghosts.length;
        // the after-images go out one by one, from where the step began
        tr.ghosts.forEach((m, i) => {
          m.opacity = 0.55 * THREE.MathUtils.clamp(1.25 - k * 1.9 + ((i + 1) / n - 1) * 0.6, 0, 1);
        });
        tr.streak.uniforms.uAlpha.value = 0.8 * (1 - k) * (1 - k);
      }

      // telegraphs follow the enemies' states; the event supplies the windup length
      const seen = new Set<number>();
      for (const e of s.enemies) {
        if (e.state === 'dead' || e.state === 'spawning') continue;
        const kind = c.enemies.kinds[e.kind];
        let tg = telegraphs.get(e.id);
        if (e.state === 'windup' && (!tg || tg.after >= 0)) {
          if (tg) dropTelegraph(e.id, tg);
          const mode = kind.lunge ? 'lunge' : 'aim';
          const at = enemyPos(e.id);
          tg = {
            mesh: takeLane(mode, hueColor[e.kind]),
            mat: null as unknown as THREE.ShaderMaterial,
            mode,
            duration: Math.max(durations.get(e.id) ?? e.t, 1e-3),
            after: -1,
            origin: at ? { x: at.x, z: at.z } : { ...e.pos },
            dir: { ...e.aimDir },
            length: 0,
          };
          tg.mat = tg.mesh.material as THREE.ShaderMaterial;
          tg.coverMat = (tg.mesh.children[0] as THREE.Mesh | undefined)?.material as THREE.ShaderMaterial | undefined;
          telegraphs.set(e.id, tg);
        }
        if (!tg) continue;
        seen.add(e.id);
        const u = tg.mat.uniforms;
        const winding = e.state === 'windup';
        const lunging = tg.mode === 'lunge' && e.state === 'attack';
        if (winding) {
          u.uProgress.value = THREE.MathUtils.clamp(1 - e.t / tg.duration, 0, 1);
          u.uFlash.value = 0;
          u.uAlpha.value = 1;
        } else {
          // the attack is out: flash, then fade (a lunge lane stays lit while the lunge runs)
          if (tg.after < 0) tg.after = 0;
          if (!lunging) tg.after += dt;
          const k = tg.after / fx.telegraph.linger;
          if (k >= 1) {
            dropTelegraph(e.id, tg);
            continue;
          }
          u.uProgress.value = 1;
          u.uFlash.value = 1 - k;
          u.uAlpha.value = 1 - k;
        }
        u.uTime.value = time;
        u.uCalm.value = calm ? 1 : 0;
        let width: number;
        if (tg.mode === 'lunge') {
          // from the enemy's centre to where its leading edge will reach
          tg.length = (kind.lunge?.distance ?? 0) + e.radius;
          width = e.radius * 2;
        } else {
          // tracks the target until the shot; ends where the bolt would stop
          if (winding) {
            const at = enemyPos(e.id);
            tg.origin = at ? { x: at.x, z: at.z } : { ...e.pos };
            tg.dir = { ...e.aimDir };
            tg.length = Math.min(rayLength(tg.origin, tg.dir, s.arena), (kind.bolt?.speed ?? 0) * (kind.bolt?.life ?? 0));
          }
          const p = u.uProgress.value as number;
          width = THREE.MathUtils.lerp(fx.telegraph.aimStartWidth, fx.telegraph.aimEndWidth, p * p);
        }
        tg.mesh.position.set(tg.origin.x, tg.mode === 'lunge' ? 0.03 : 0.04, tg.origin.z);
        tg.mesh.rotation.y = yawOf(tg.dir);
        tg.mesh.scale.set(Math.max(tg.length, 0.01), 1, width);
        u.uAspect.value = tg.length / Math.max(width, 1e-3);
        u.uLength.value = tg.length;
        if (tg.coverMat) {
          const cu = tg.coverMat.uniforms;
          cu.uProgress.value = u.uProgress.value;
          cu.uFlash.value = u.uFlash.value;
          cu.uAspect.value = u.uAspect.value;
          cu.uAlpha.value = (u.uAlpha.value as number) * fx.telegraph.coverOpacity;
        }
      }
      for (const [id, tg] of telegraphs) if (!seen.has(id)) dropTelegraph(id, tg);
      for (const id of durations.keys()) if (!s.enemies.some((e) => e.id === id)) durations.delete(id);

      // aura rings: always on the deck around anything that jams, stronger when it has you
      const jamming = new Set<number>();
      for (const e of s.enemies) {
        const jam = c.enemies.kinds[e.kind].jam;
        if (!jam || e.state === 'dead' || e.state === 'spawning') continue;
        jamming.add(e.id);
        let au = auras.get(e.id);
        if (!au) {
          au = takeAura(hueColor[e.kind]);
          auras.set(e.id, au);
        }
        const at = enemyPos(e.id);
        const x = at ? at.x : e.pos.x;
        const z = at ? at.z : e.pos.z;
        const inside = Math.hypot(playerPos.x - x, playerPos.z - z) <= jam.radius ? 1 : 0;
        au.fade = approach(au.fade, 1, 4, dt);
        au.inside = approach(au.inside, inside, 8, dt);
        au.mesh.position.set(x, 0.025, z);
        au.mesh.scale.set(jam.radius, 1, jam.radius);
        au.mat.uniforms.uTime.value = time;
        au.mat.uniforms.uInside.value = au.inside;
        au.mat.uniforms.uAlpha.value = fx.aura.opacity * au.fade * (1 + fx.aura.insideBoost * au.inside);
      }
      for (const [id, au] of auras) {
        if (jamming.has(id)) continue;
        au.mesh.visible = false;
        auraPool.push(au.mesh);
        auras.delete(id);
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
