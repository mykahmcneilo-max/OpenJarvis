// CC0 PBR textures (Poly Haven rock_face, metal_plate); see public/rudy/textures/LICENSE.md. Drafted by the free local agent.
import { useEffect, useMemo } from 'react';
import { useLoader } from '@react-three/fiber';
import * as THREE from 'three';

const T = '/rudy/textures/';

function tiled(tex: THREE.Texture, rx: number, ry: number, srgb: boolean): THREE.Texture {
  const clone = tex.clone();
  clone.wrapS = THREE.RepeatWrapping;
  clone.wrapT = THREE.RepeatWrapping;
  clone.repeat.set(rx, ry);
  clone.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  clone.needsUpdate = true;
  return clone;
}

export function RockMaterial({ rx, ry }: { rx: number; ry: number }) {
  const [map, normal] = useLoader(THREE.TextureLoader, [T + 'rock_face_diff_1k.jpg', T + 'rock_face_nor_gl_1k.jpg']);
  const m = useMemo(() => ({ map: tiled(map, rx, ry, true), normal: tiled(normal, rx, ry, false) }), [map, normal, rx, ry]);
  useEffect(() => () => { m.map.dispose(); m.normal.dispose(); }, [m]);
  return <meshStandardMaterial map={m.map} normalMap={m.normal} color="#5a4a3c" roughness={0.95} metalness={0} />;
}

export function PlateMaterial({ rx, ry, tint = '#8a96a8', emissive = '#000000', intensity = 0 }: { rx: number; ry: number; tint?: string; emissive?: string; intensity?: number }) {
  const [map, normal, rough] = useLoader(THREE.TextureLoader, [T + 'metal_plate_diff_1k.jpg', T + 'metal_plate_nor_gl_1k.jpg', T + 'metal_plate_rough_1k.jpg']);
  const m = useMemo(() => ({ map: tiled(map, rx, ry, true), normal: tiled(normal, rx, ry, false), rough: tiled(rough, rx, ry, false) }), [map, normal, rough, rx, ry]);
  useEffect(() => () => { m.map.dispose(); m.normal.dispose(); m.rough.dispose(); }, [m]);
  return <meshStandardMaterial map={m.map} normalMap={m.normal} roughnessMap={m.rough} color={tint} metalness={0.55} roughness={1} emissive={emissive} emissiveIntensity={intensity} />;
}
