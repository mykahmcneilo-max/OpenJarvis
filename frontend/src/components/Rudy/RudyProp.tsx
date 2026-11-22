// CC0 props (Kenney, Quaternius) from poly.pizza; see public/rudy/models/LICENSE.md. Drafted by the free local agent.

import { useEffect, useMemo } from 'react';
import { useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { disposeClone } from './dispose-clone';
import { bboxMinY, groundOffset } from './grounding';

export const PROP_URLS = { screen: '/rudy/models/computer-screen.glb', crate: '/rudy/models/crate.glb', pickupCrate: '/rudy/models/pickup-crate.glb' } as const;
export type PropKind = keyof typeof PROP_URLS;

export function RudyProp({ kind, position, rotation = 0, scale = 1, glow }: { kind: PropKind; position: [number, number, number]; rotation?: number; scale?: number; glow?: string }) {
  const gltf = useLoader(GLTFLoader, PROP_URLS[kind]);
  const model = useMemo(() => {
    const c = gltf.scene.clone(true);
    c.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (glow) {
        const m = (mesh.material as THREE.MeshStandardMaterial).clone();
        if (m.color && m.color.getHSL({ h: 0, s: 0, l: 0 }).l < 0.25) {
          m.emissive = new THREE.Color(glow);
          m.emissiveIntensity = 0.6;
        }
        mesh.material = m;
      }
    });
    return c;
  }, [gltf.scene, glow]);

  useEffect(() => () => { if (glow) disposeClone(model, true); }, [model, glow]);
  const lift = useMemo(() => groundOffset(bboxMinY(model), scale), [model, scale]);
  return <primitive object={model} position={[position[0], position[1] + lift, position[2]]} rotation={[0, rotation, 0]} scale={scale} />;
}
