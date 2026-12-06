// Outlines and see-through silhouettes for the replica's meshes. Both are copies
// of a mesh that share its geometry (and, for a skinned mesh, its skeleton), added
// as a child with no offset, so they bend and move exactly with it.
import * as THREE from 'three';

/** A copy of `mesh` drawn with `material`: same geometry, same skeleton and bind. */
export function shadowCopy(mesh: THREE.Mesh, material: THREE.Material, name: string): THREE.Mesh {
  let copy: THREE.Mesh;
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
    const src = mesh as THREE.SkinnedMesh;
    const sk = new THREE.SkinnedMesh(src.geometry, material);
    sk.bindMode = src.bindMode;
    sk.bind(src.skeleton, src.bindMatrix);
    // a posed model's bounds move with the bones; never cull it by its rest pose
    sk.frustumCulled = false;
    copy = sk;
  } else {
    copy = new THREE.Mesh(mesh.geometry, material);
  }
  copy.name = name;
  copy.castShadow = false;
  copy.receiveShadow = false;
  copy.raycast = () => {};
  mesh.add(copy);
  return copy;
}

/**
 * See-through silhouette material: drawn only where something well in front
 * hides the mesh (a pillar, a crate). Like `xrayMaterial` in materials.ts, but a
 * MeshBasicMaterial, so it bends with the skeleton. The depth test is made `pull`
 * world units nearer the camera, so the replica's own parts don't count as cover.
 */
export function skinnedXrayMaterial(color: THREE.ColorRepresentation, opacity: number, pull: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    depthFunc: THREE.GreaterDepth,
    toneMapped: false,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPull = { value: pull };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float uPull;\nvoid main() {')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  gl_Position.z += projectionMatrix[2][2] * uPull;');
  };
  m.customProgramCacheKey = () => 'skinned-xray';
  return m;
}
