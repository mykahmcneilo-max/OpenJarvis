// Cheap contact shadow: one soft dark blob under a unit so it visibly stands on the ground. Shared texture and geometry.

import { useMemo } from 'react';
import * as THREE from 'three';

let blob: THREE.CanvasTexture | null = null;
function blobTexture(): THREE.CanvasTexture {
  if (blob) return blob;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.6, 'rgba(0,0,0,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  }
  blob = new THREE.CanvasTexture(c);
  return blob;
}

export function ContactShadow({ radius = 0.55, opacity = 1 }: { radius?: number; opacity?: number }) {
  const map = useMemo(blobTexture, []);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]} renderOrder={1}>
      <planeGeometry args={[radius * 2, radius * 2]} />
      <meshBasicMaterial map={map} transparent opacity={opacity} depthWrite={false} />
    </mesh>
  );
}
