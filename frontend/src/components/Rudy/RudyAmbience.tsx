// Cheap ambient life: shimmering sea around the island and flags that sway. Both freeze under reduced motion.

import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { WATER_TOP } from './grounding';

function rippleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    for (let i = 0; i < 46; i++) {
      const x = (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1 * 128; const y = (Math.sin(i * 78.233) * 12543.123 % 1 + 1) % 1 * 128;
      ctx.strokeStyle = `rgba(255,255,255,${0.12 + (i % 4) * 0.05})`; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.ellipse(x, y, 5 + (i % 5) * 2, 1.6, 0, 0, Math.PI * 2); ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(26, 26);
  return t;
}

/** Open water out to the horizon with a drifting highlight layer; sits just under the rim water tiles. */
export function RudySea({ reduced }: { reduced: boolean }) {
  const ripple = useMemo(rippleTexture, []);
  useEffect(() => () => ripple.dispose(), [ripple]);
  const base = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    if (reduced) return;
    const t = clock.elapsedTime;
    ripple.offset.set(t * 0.012, t * 0.007);
    if (base.current) base.current.emissiveIntensity = 0.16 + Math.sin(t * 0.8) * 0.05;
  });
  return (
    <group position={[0, WATER_TOP - 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh receiveShadow><circleGeometry args={[260, 48]} /><meshStandardMaterial ref={base} color="#3f8fc4" emissive="#2a7fb8" emissiveIntensity={0.16} roughness={0.35} metalness={0.1} /></mesh>
      <mesh position={[0, 0, 0.02]}><circleGeometry args={[260, 48]} /><meshBasicMaterial map={ripple} transparent opacity={0.55} depthWrite={false} fog /></mesh>
    </group>
  );
}

/** Wraps a flag (or banner) so it sways gently in the wind. */
export function Sway({ position, phase = 0, reduced, children }: { position: [number, number, number]; phase?: number; reduced: boolean; children: ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!g.current || reduced) return;
    const t = clock.elapsedTime * 1.6 + phase;
    g.current.rotation.y = Math.sin(t) * 0.16;
    g.current.rotation.z = Math.sin(t * 1.7) * 0.03;
  });
  return <group ref={g} position={position}>{children}</group>;
}
