// React side of grounding: measure the top of a loaded model so its label can sit just above it.

import { useRef, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export { labelY, terrainHeightAt } from './grounding';

/** Height of the top of whatever is inside `ref` (world units above the group's own origin), re-measured while models stream in. */
export function useTopY(ref: RefObject<THREE.Object3D | null>, fallback: number): number {
  const [top, setTop] = useState(fallback);
  const frames = useRef(0);
  useFrame(() => {
    const g = ref.current;
    if (!g || frames.current > 900) return;
    if (frames.current++ % 20) return;
    g.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(g);
    if (box.isEmpty()) return;
    const y = box.max.y - g.getWorldPosition(new THREE.Vector3()).y;
    if (y > 0.2 && Math.abs(y - top) > 0.05) setTop(y);
  });
  return top;
}
