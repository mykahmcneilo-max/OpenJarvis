// The General as a little character on the map: click it (or Tab to the name tag and press Enter) to open the chat.
// Replies float above it as bubbles. The 3D side projects the head position onto a DOM overlay; the overlay owns the
// bubbles and the focusable name tag so keyboard and screen-reader users can reach it.

import { Suspense, useEffect, useRef, useState, type RefObject } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { RudyGlbAgent } from './RudyGlbAgent';
import { ContactShadow } from './RudyContactShadow';
import { terrainHeightAt } from './grounding-react';
import { GOLD } from './rudy-3d-kit';
import type { Say } from './RudyReplyBubbles';

export const GENERAL_POS: [number, number] = [-4.5, 6.5];
const GENERAL_SCALE = 1.3;
/** Officer model height at scale 1 (rigged models have no reliable bounding box). */
const GENERAL_HEIGHT = 1.9;
const BUBBLE_LINGER_MS = 25000;

export function RudyGeneral({ overlay, onOpen, reduced }: { overlay: RefObject<HTMLDivElement | null>; onOpen: () => void; reduced: boolean }) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const top = GENERAL_HEIGHT;
  const { camera, size, gl } = useThree();
  const v = useRef(new THREE.Vector3());
  const last = useRef('');
  useFrame(({ clock }) => {
    if (body.current && !reduced) body.current.position.y = Math.max(0, Math.sin(clock.elapsedTime * 2.2)) * 0.06;
    const el = overlay.current; const g = root.current;
    if (!el || !g) return;
    g.getWorldPosition(v.current); v.current.y += top * GENERAL_SCALE + 0.35; v.current.project(camera);
    const x = Math.round((v.current.x * 0.5 + 0.5) * size.width); const y = Math.round((-v.current.y * 0.5 + 0.5) * size.height);
    const show = v.current.z < 1 && x > -40 && x < size.width + 40 && y > -40 && y < size.height + 40;
    const key = `${x},${y},${show}`;
    if (key === last.current) return;
    last.current = key;
    el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    el.style.visibility = show ? 'visible' : 'hidden';
  });
  const [x, z] = GENERAL_POS;
  return (
    <group ref={root} position={[x, terrainHeightAt(x, z), z]} rotation={[0, 0.5, 0]} scale={GENERAL_SCALE}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); gl.domElement.style.cursor = 'pointer'; }}
      onPointerOut={() => { gl.domElement.style.cursor = ''; }}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onOpen(); }}>
      <ContactShadow radius={0.85} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}><ringGeometry args={[0.95, 1.1, 32]} /><meshBasicMaterial color={GOLD} transparent opacity={0.8} /></mesh>
      <group ref={body}>
        <Suspense fallback={null}><RudyGlbAgent clip="idle" tint="#d4a843" scale={1.0} officer /></Suspense>
        {/* Peaked cap and gold badge: the General's silhouette. */}
        <group position={[0, top - 0.16, 0]}>
          <mesh position={[0, 0.1, 0]} castShadow><cylinderGeometry args={[0.27, 0.31, 0.22, 16]} /><meshStandardMaterial color="#1c2c4a" roughness={0.7} /></mesh>
          <mesh position={[0, 0.215, 0]}><cylinderGeometry args={[0.33, 0.3, 0.05, 16]} /><meshStandardMaterial color="#f2f2ea" roughness={0.6} /></mesh>
          <mesh position={[0, 0.01, 0.3]} rotation={[0.25, 0, 0]} castShadow><cylinderGeometry args={[0.3, 0.3, 0.035, 16, 1, false, -Math.PI / 2, Math.PI]} /><meshStandardMaterial color="#10192c" roughness={0.5} /></mesh>
          <mesh position={[0, 0.12, 0.315]}><octahedronGeometry args={[0.07, 0]} /><meshStandardMaterial color={GOLD} emissive={GOLD} emissiveIntensity={0.7} metalness={0.8} roughness={0.3} /></mesh>
        </group>
      </group>
    </group>
  );
}

/** DOM half: floating reply bubbles and the focusable name tag. Positioned each frame by RudyGeneral. */
export function RudyGeneralOverlay({ overlay, say, onOpen }: { overlay: RefObject<HTMLDivElement | null>; say: Say; onOpen: () => void }) {
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (!say.lines.length && !say.typing) return;
    setFresh(true);
    const t = window.setTimeout(() => setFresh(false), BUBBLE_LINGER_MS);
    return () => window.clearTimeout(t);
  }, [say]);
  const lines = fresh ? say.lines.slice(-3) : [];
  return (
    <div ref={overlay} className="pointer-events-none absolute left-0 top-0 z-[5] flex w-56 flex-col items-center gap-1" aria-label="General overlay controls" role="status" style={{ visibility: 'hidden' }}>
      <div aria-live="polite" className="flex w-full flex-col items-center gap-1">
        {lines.map((b, i) => (
          <p key={`${i}-${b}`} className="rudy-pop max-w-full rounded-2xl rounded-bl-sm border border-white/50 bg-white/85 px-3 py-1.5 text-center text-xs text-[#0b1726] shadow-lg backdrop-blur-md">{b}</p>
        ))}
        {fresh && say.typing && (
          <p role="status" aria-label="The General is typing" aria-live="polite" className="flex items-center gap-1 rounded-2xl bg-white/85 px-3 py-2 shadow-lg">
            {[0, 1, 2].map((d) => <span key={d} className="rudy-typing size-1.5 rounded-full bg-[#4d6a85]" style={{ animationDelay: `${d * 140}ms` }} />)}
          </p>
        )}
      </div>
      <button type="button" onClick={onOpen} aria-label="Talk to the General (opens chat)"
        className="pointer-events-auto rounded-full border border-[#f0c040]/70 bg-[#0b1726]/60 px-3 py-0.5 text-[11px] font-semibold tracking-wide text-[#ffd76a] shadow-lg backdrop-blur-xl hover:bg-[#0b1726]/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffd76a]">
        ★ General
      </button>
    </div>
  );
}
