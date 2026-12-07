// Loads the replica model (public/models/replica.glb, built by tools/replica/).
// The file lives in public/, so Vite copies it as is; the base path keeps the
// URL right under the GitHub Pages sub-path.
import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface ReplicaAsset {
  /** the whole model: skeleton, skinned suit and body, rigid parts */
  scene: THREE.Group;
  /** animation clips in the file (none yet; the animation tasks add them) */
  clips: THREE.AnimationClip[];
}

export const REPLICA_URL = `${import.meta.env.BASE_URL}models/replica.glb`;

export async function loadReplica(url: string): Promise<ReplicaAsset> {
  const gltf = await new GLTFLoader().loadAsync(url);
  return { scene: gltf.scene, clips: gltf.animations };
}

/** Milliseconds the title waits for the model before it gives up and plays with the capsule. */
export const REPLICA_LOAD_TIMEOUT_MS = 25_000;

/**
 * `load`, or a rejection once `ms` have passed without it settling (a stalled
 * request). The timer is cleared when `load` settles first. A load that finishes
 * after the deadline is ignored: the race is already over, and its result (or
 * error) is dropped, never applied.
 */
export function withDeadline<T>(load: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`replica load timed out after ${ms} ms`)), ms);
  });
  // a late failure of the load itself must not surface as an unhandled rejection
  load.catch(() => {});
  return Promise.race([load, late]).finally(() => clearTimeout(timer));
}
