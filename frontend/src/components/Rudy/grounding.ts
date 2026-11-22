// One place that decides where the ground is. The hex island is built from KayKit tiles whose top face sits at
// the tile origin (local y = 0), so with the tile placed at y = 0 every land tile top is TILE_TOP and the outer
// ring of water tiles is WATER_TOP. Models are lifted by their own bounding box so their feet touch that surface.

import * as THREE from 'three';
import { CITY_HEX_R, ISLANDS, type Island } from './biome-layout';

export const HEX_S = 2;
export const HEX_R = CITY_HEX_R; // the city island; the four biome islands are in biome-layout ISLANDS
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

/** The island whose land (hex edge < its radius) is under a world x,z, or null over open sea. */
export function islandAt(x: number, z: number): Island | null {
  for (const i of ISLANDS) {
    const dx = x - i.center[0]; const dz = z - i.center[1];
    if (Math.hypot(dx, dz) > (i.hexR + 1) * HEX_S * 2) continue;
    const [q, r] = hexAt(dx, dz);
    if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) < i.hexR) return i;
  }
  return null;
}

/** Height of the walkable surface at a world x,z: land tile top on an island, water level on the rim and out at sea. */
export function terrainHeightAt(x: number, z: number): number {
  return islandAt(x, z) ? TILE_TOP : WATER_TOP;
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
