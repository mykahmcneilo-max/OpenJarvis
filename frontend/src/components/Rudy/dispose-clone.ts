import * as THREE from 'three';

/**
 * Free what a per-instance clone owns on the GPU when it goes away. A skinned clone has its own
 * Skeleton (and bone texture); `ownMaterials` is set when the clone replaced shared materials with
 * copies. Shared geometry and textures are never touched.
 */
export function disposeClone(root: THREE.Object3D, ownMaterials = false): void {
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh) mesh.skeleton?.dispose();
    if (ownMaterials && (o as THREE.Mesh).isMesh) {
      const m = (o as THREE.Mesh).material;
      for (const material of Array.isArray(m) ? m : [m]) material?.dispose();
    }
  });
}
