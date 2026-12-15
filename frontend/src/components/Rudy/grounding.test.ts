import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bboxMinY, groundOffset, groundedY, hexAt, hexCenter, labelY, TILE_TOP, terrainHeightAt, WATER_TOP } from './grounding';

describe('grounding', () => {
  it('hexAt inverts hexCenter', () => {
    for (const [q, r] of [[0, 0], [3, -2], [-5, 4], [7, 7], [-13, 1]]) {
      const [x, z] = hexCenter(q, r);
      expect(hexAt(x, z)).toEqual([q, r]);
      expect(hexAt(x + 0.3, z - 0.2)).toEqual([q, r]);
    }
  });
  it('land is at the tile top, the rim and open sea at water level', () => {
    expect(terrainHeightAt(0, 0)).toBe(TILE_TOP);
    expect(terrainHeightAt(...hexCenter(5, -3))).toBe(TILE_TOP);
    expect(terrainHeightAt(-60, 60)).toBe(WATER_TOP); // open sea between the city and the desert
    expect(terrainHeightAt(200, 0)).toBe(WATER_TOP);
    expect(WATER_TOP).toBeLessThan(TILE_TOP);
  });
  it('offsets a model so its lowest point touches the surface', () => {
    expect(groundOffset(-0.5, 2)).toBeCloseTo(1);
    expect(groundOffset(0.25, 4, 1)).toBeCloseTo(0);
    expect(groundOffset(0, 1, WATER_TOP)).toBe(WATER_TOP);
  });
  it('measures a real object bounding box', () => {
    const geo = new THREE.BoxGeometry(1, 2, 1).translate(0, 0.5, 0); // y from -0.5 to 1.5
    const holder = new THREE.Group(); holder.add(new THREE.Mesh(geo));
    expect(bboxMinY(holder)).toBeCloseTo(-0.5);
    expect(groundedY(holder, 2, 0, 0)).toBeCloseTo(1); // scaled feet at -1, lifted to 0
    expect(groundedY(holder, 1, 200, 0)).toBeCloseTo(WATER_TOP + 0.5);
    expect(bboxMinY(new THREE.Group())).toBe(0);
  });
  it('puts labels just above the top', () => {
    expect(labelY(5)).toBeGreaterThan(5);
    expect(labelY(5, 1)).toBe(6);
  });
});

describe('bboxMinY and rigged models', () => {
  it('ignores skinned meshes', () => {
    const holder = new THREE.Group();
    holder.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1))); // min y -0.5
    const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(1, 40, 1));
    holder.add(skinned);
    expect(bboxMinY(holder)).toBeCloseTo(-0.5);
  });
});
