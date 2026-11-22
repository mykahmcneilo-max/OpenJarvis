import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { keepIfEqual } from '../../lib/rudy-feed';
import { disposeClone } from './dispose-clone';

describe('disposeClone', () => {
  it('disposes the skeleton of skinned clones and only copied materials when asked', () => {
    const bone = new THREE.Bone();
    const skinned = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
    skinned.add(bone);
    skinned.bind(new THREE.Skeleton([bone]));
    const skeleton = vi.spyOn(skinned.skeleton, 'dispose');
    const material = vi.spyOn(skinned.material as THREE.Material, 'dispose');
    const root = new THREE.Group().add(skinned);
    disposeClone(root);
    expect(skeleton).toHaveBeenCalledTimes(1);
    expect(material).not.toHaveBeenCalled();
    disposeClone(root, true);
    expect(material).toHaveBeenCalledTimes(1);
  });
});

describe('keepIfEqual', () => {
  it('keeps the old reference when a refetch is identical so memo chains do not rebuild', () => {
    const a = [{ id: '1', status: 'done' }];
    expect(keepIfEqual(a, [{ id: '1', status: 'done' }])).toBe(a);
    const b = [{ id: '1', status: 'blocked' }];
    expect(keepIfEqual(a, b)).toBe(b);
    expect(keepIfEqual(undefined, b)).toBe(b);
  });
});
