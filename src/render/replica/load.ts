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
