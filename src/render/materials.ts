// A3 "Night shift" look: three-step toon shading, inverted-hull outlines and
// the shared colour palette. Every mesh in the game view gets its material here,
// so the look stays consistent and materials are shared (one per colour).
import * as THREE from 'three';

/** A3 palette (from the "Ship Look Mockups" artifact, variant A3). */
export const PALETTE = {
  background: '#0b0d13',
  floor: '#3a4050',
  floor2: '#343a48',
  wall: '#454c5e',
  trim: '#6b5a92',
  steel: '#7c8697',
  dark: '#22252e',
  wood: '#7a5640',
  crate: '#8a6a3e',
  crate2: '#6a502e',
  metal: '#566070',
  seat: '#6c3236',
  outline: '#05060a',
  ambient: '#7d8fd0',
  moon: '#9fb4ff',
  lamp: '#ffb35c',
  grow: '#5ef2c2',
  violet: '#a77bff',
  ember: '#ff7a3d',
  replica: '#2f4a7a',
} as const;

/** Outline thickness for props (A3 value) and for actors (a touch thicker so they read at game zoom). */
export const OUTLINE = 0.02;
export const ACTOR_OUTLINE = 0.035;

/** Three-step toon ramp: tones 70 / 165 / 255 in a 3x1 texture, nearest filtering. */
function makeGradient(): THREE.DataTexture {
  const tones = [70, 165, 255];
  const data = new Uint8Array(tones.length * 4);
  tones.forEach((t, i) => data.set([t, t, t, 255], i * 4));
  const tex = new THREE.DataTexture(data, tones.length, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export interface MaterialKit {
  /** Shared toon material for a colour (cached). */
  toon(color: THREE.ColorRepresentation): THREE.MeshToonMaterial;
  /** A new (unshared) toon material, for meshes whose colour or glow animates. */
  toonUnique(color: THREE.ColorRepresentation, emissive?: THREE.ColorRepresentation, emissiveIntensity?: number): THREE.MeshToonMaterial;
  /** Shared unlit glow material (eyes, lamps, bolts). */
  glow(color: THREE.ColorRepresentation): THREE.MeshBasicMaterial;
  outline: THREE.MeshBasicMaterial;
  /** Soft round blob shadow material (black, 0.22 opacity, soft edge). */
  blob: THREE.MeshBasicMaterial;
  /** White radial falloff texture for halos and soft glows. */
  glowTex: THREE.Texture;
  /** The three-step toon ramp, for materials a view owns and disposes itself. */
  gradientMap: THREE.Texture;
  dispose(): void;
}

export function createMaterialKit(): MaterialKit {
  const gradientMap = makeGradient();
  const toons = new Map<string, THREE.MeshToonMaterial>();
  const glows = new Map<string, THREE.MeshBasicMaterial>();
  const unique: THREE.Material[] = [];
  const key = (c: THREE.ColorRepresentation) => new THREE.Color(c).getHexString();

  const outline = new THREE.MeshBasicMaterial({ color: PALETTE.outline, side: THREE.BackSide });
  const glowTex = makeGlowTexture();
  const blob = new THREE.MeshBasicMaterial({ color: '#000000', map: glowTex, transparent: true, opacity: 0.22, depthWrite: false });

  return {
    toon(color) {
      const k = key(color);
      let m = toons.get(k);
      if (!m) {
        m = new THREE.MeshToonMaterial({ color, gradientMap });
        toons.set(k, m);
      }
      return m;
    },
    toonUnique(color, emissive = '#000000', emissiveIntensity = 1) {
      const m = new THREE.MeshToonMaterial({ color, gradientMap, emissive, emissiveIntensity });
      unique.push(m);
      return m;
    },
    glow(color) {
      const k = key(color);
      let m = glows.get(k);
      if (!m) {
        m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
        glows.set(k, m);
      }
      return m;
    },
    outline,
    blob,
    glowTex,
    gradientMap,
    dispose() {
      for (const m of toons.values()) m.dispose();
      for (const m of glows.values()) m.dispose();
      for (const m of unique) m.dispose();
      outline.dispose();
      blob.dispose();
      glowTex.dispose();
      gradientMap.dispose();
    },
  };
}

/**
 * Adds an inverted-hull outline: a back-face copy of the mesh, grown by
 * `thickness` on each side (per axis, from the geometry's bounding box).
 */
export function addOutline(mesh: THREE.Mesh, kit: MaterialKit, thickness = OUTLINE): THREE.Mesh {
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const size = g.boundingBox!.getSize(new THREE.Vector3());
  const grow = (v: number) => (v > 1e-6 ? (v + 2 * thickness) / v : 1);
  const hull = new THREE.Mesh(g, kit.outline);
  hull.scale.set(grow(size.x), grow(size.y), grow(size.z));
  // centre the grown hull on the geometry's own centre
  const c = g.boundingBox!.getCenter(new THREE.Vector3());
  hull.position.set(c.x * (1 - hull.scale.x), c.y * (1 - hull.scale.y), c.z * (1 - hull.scale.z));
  hull.castShadow = false;
  hull.receiveShadow = false;
  hull.raycast = () => {};
  mesh.add(hull);
  return hull;
}

/**
 * Outline material for meshes that bend (skinned) or aren't box-shaped: drawn on
 * a back-face copy of the mesh, with every vertex pushed out along its normal in
 * the vertex shader, after skinning, so the outline follows the pose.
 * `thickness` is in the mesh's own units (divide a world thickness by the
 * model's scale). Works for plain meshes too.
 */
export function normalOutlineMaterial(thickness: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: PALETTE.outline, side: THREE.BackSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uOutline = { value: thickness };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float uOutline;\nvoid main() {')
      .replace(
        '#include <skinning_vertex>',
        `#include <skinning_vertex>
        #ifdef USE_SKINNING
          transformed += normalize( objectNormal ) * uOutline;
        #else
          transformed += normalize( normal ) * uOutline;
        #endif`,
      );
  };
  m.customProgramCacheKey = () => 'normal-outline';
  return m;
}

/** Toon mesh with an outline, casting and receiving shadows. */
export function toonMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  kit: MaterialKit,
  thickness = OUTLINE,
): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = true;
  m.receiveShadow = true;
  if (thickness > 0) addOutline(m, kit, thickness);
  return m;
}

/**
 * Fresnel rim shell (additive), used for the replica's faint violet edge. The
 * camera is orthographic, so the view direction is constant (+z in view space).
 */
export function rimMaterial(color: THREE.ColorRepresentation, strength: number, power = 2.2): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength }, uPower: { value: power } },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      void main() {
        vN = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uStrength; uniform float uPower;
      varying vec3 vN;
      void main() {
        float rim = pow(1.0 - clamp(abs(vN.z), 0.0, 1.0), uPower) * uStrength;
        gl_FragColor = vec4(uColor * rim, rim);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * See-through silhouette: drawn only where something well in front hides the
 * mesh (a pillar, a crate). The shell is tested `pull` units nearer the camera
 * than it really is, so the actor's own parts in front of it don't count as
 * cover. The camera is orthographic, so that is a plain shift in depth.
 */
export function xrayMaterial(color: THREE.ColorRepresentation, opacity: number, pull: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uPull: { value: pull } },
    vertexShader: /* glsl */ `
      uniform float uPull;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z += projectionMatrix[2][2] * uPull;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uOpacity;
      void main() { gl_FragColor = vec4(uColor, uOpacity); }`,
    transparent: true,
    depthWrite: false,
    depthFunc: THREE.GreaterDepth,
  });
}

/** Soft radial glow texture for bolts and lamp halos (white, alpha falls off). */
export function makeGlowTexture(size = 64): THREE.Texture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r = Math.min(1, Math.hypot(dx, dy) * 2);
      const a = Math.pow(1 - r, 1.6);
      data.set([255, 255, 255, Math.round(a * 255)], (y * size + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
