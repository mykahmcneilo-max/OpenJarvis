// One place that decides where the ground is: island-shape.heightAt (flat plateau at TILE_TOP, a beach sloping to WATER_TOP).
// The hex helpers stay as the internal grid that scatters trees and rocks. Models are lifted by their own bounding box so their feet touch that surface.

import * as THREE from 'three';
import { ISLANDS, type Island } from './biome-layout';
import { heightAt, islandSpecAt } from './island-shape';

export const HEX_S = 2;
export const TILE_TOP = 0;
/** hex_water.gltf top is local y = -0.2, scaled by HEX_S. */
export const WATER_TOP = -0.2 * HEX_S;

/** Tile centre in world x,z for axial hex coordinates. */
export function hexCenter(q: number, r: number): [number, number] {
  return [(q + r / 2) * Math.sqrt(3) * HEX_S, r * 1.5 * HEX_S];
}

/** The tile (axial q,r) under a world x,z. */
export function hexAt(x: number, z: number): [number, number] {
  const r = z / (1.5 * HEX_S);
  const q = x / (Math.sqrt(3) * HEX_S) - r / 2;
  let rq = Math.round(q); let rr = Math.round(r); const rs = Math.round(-q - r);
  const dq = Math.abs(rq - q); const dr = Math.abs(rr - r); const ds = Math.abs(rs - (-q - r));
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return [rq + 0, rr + 0];
}

/** The island whose land (inside its organic shore line) is under a world x,z, or null over open sea. */
export function islandAt(x: number, z: number): Island | null {
  const s = islandSpecAt(x, z);
  return s ? ISLANDS.find((i) => i.spec === s)! : null;
}

/** Height of the walkable surface at a world x,z: flat plateau inland, sloping to the beach, water level at sea. */
export function terrainHeightAt(x: number, z: number): number {
  return heightAt(x, z);
}

/** Local-space lowest point of a model (its bounding box min y); 0 for an empty model. */
export function bboxMinY(obj: THREE.Object3D): number {
  // Rigged (skinned) meshes are skipped: their box depends on the bind pose and can be wildly off. Characters stand on the origin.
  const box = new THREE.Box3(); const part = new THREE.Box3();
  obj.updateWorldMatrix(true, true);
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
    part.setFromObject(m, true);
    box.union(part);
  });
  return box.isEmpty() ? 0 : box.min.y;
}

/** Position y that puts a model whose lowest point is `minY` (in model units) on `surfaceY` at the given scale. */
export function groundOffset(minY: number, scale: number, surfaceY = TILE_TOP): number {
  return surfaceY - minY * scale;
}

/** Y for a model sitting on the terrain under world (x,z). */
export function groundedY(obj: THREE.Object3D, scale: number, x: number, z: number): number {
  return groundOffset(bboxMinY(obj), scale, terrainHeightAt(x, z));
}

/** Label height: just above the top of what it names. */
export function labelY(topY: number, gap = 0.7): number {
  return topY + gap;
}
