// Camera and view framing. The game view (canvas) is letterboxed to at most
// 16:9 inside the window; the orthographic isometric camera then fits the
// whole cargo hold inside that view, whatever its shape.
import * as THREE from 'three';

/** The game view is never wider than this (CLAUDE.md: "The game view is capped at 16:9"). */
export const MAX_ASPECT = 16 / 9;

/** Isometric view direction, from the target toward the camera. */
export const ISO_DIR = new THREE.Vector3(1, 0.816, 1).normalize();
const CAMERA_DISTANCE = 30;
/** Fit margin around the framed points (A3: bounds * 1.05). */
export const FIT_MARGIN = 1.05;

export interface ViewBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where the game view sits inside a `winW` x `winH` window (CSS px). Wider than
 * 16:9: full height, 16:9 width, centred (the side space is left for UI panels).
 * Otherwise the view fills the window, and the camera fit keeps the hold visible.
 */
export function fitViewport(winW: number, winH: number, maxAspect = MAX_ASPECT): ViewBox {
  const w = Math.max(1, winW);
  const h = Math.max(1, winH);
  if (w / h > maxAspect) {
    const width = Math.round(h * maxAspect);
    return { left: Math.floor((w - width) / 2), top: 0, width, height: h };
  }
  return { left: 0, top: 0, width: w, height: h };
}

/** Orthographic isometric camera looking at `target` from direction (1, 0.816, 1). */
export function createIsoCamera(target: THREE.Vector3): THREE.OrthographicCamera {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  cam.position.copy(target).addScaledVector(ISO_DIR, CAMERA_DISTANCE);
  cam.lookAt(target);
  cam.updateMatrixWorld(true);
  return cam;
}

/**
 * Fits the ortho frustum around `points` (world space): projects them into
 * camera space, takes their bounds times `margin`, then widens the width or
 * the height so the frustum matches `aspect` (width / height). The bounds stay
 * centred, so everything in `points` is always inside the view.
 */
export function fitCamera(
  cam: THREE.OrthographicCamera,
  aspect: number,
  points: readonly THREE.Vector3[],
  margin = FIT_MARGIN,
): void {
  cam.updateMatrixWorld(true);
  const inv = cam.matrixWorldInverse;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const v = new THREE.Vector3();
  for (const p of points) {
    v.copy(p).applyMatrix4(inv);
    minX = Math.min(minX, v.x);
    maxX = Math.max(maxX, v.x);
    minY = Math.min(minY, v.y);
    maxY = Math.max(maxY, v.y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  let hw = ((maxX - minX) / 2) * margin;
  let hh = ((maxY - minY) / 2) * margin;
  if (hw / hh < aspect) hw = hh * aspect;
  else hh = hw / aspect;
  cam.left = cx - hw;
  cam.right = cx + hw;
  cam.top = cy + hh;
  cam.bottom = cy - hh;
  cam.updateProjectionMatrix();
}

/** The 8 corners of a box, for fitCamera. */
export function boxCorners(box: THREE.Box3): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) out.push(new THREE.Vector3(x, y, z));
  return out;
}

const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/**
 * Unprojects a point in the view (`ndcX`, `ndcY` in -1..1) onto the y = 0
 * floor. Returns rule coordinates {x, z}, or null if the ray misses the floor.
 */
export function ndcToFloor(cam: THREE.Camera, ndcX: number, ndcY: number): { x: number; z: number } | null {
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), cam);
  const hit = new THREE.Vector3();
  if (!ray.ray.intersectPlane(floorPlane, hit)) return null;
  return { x: hit.x, z: hit.z };
}
