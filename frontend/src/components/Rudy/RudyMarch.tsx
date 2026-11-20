// Handoff runners: knights carrying work between HQ and each active station. Drafted by the free local agent.

import { Suspense, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { KayTrooper, teamFor } from './RudyKayKit';
import type { Structure } from './world-layout';

function Runner({ s, phase, reduced }: { s: Structure; phase: number; reduced: boolean }) {
  const g = useRef<THREE.Group>(null);
  const a = Math.atan2(s.pos[1], s.pos[0]);
  const near = 7.5; const far = Math.hypot(s.pos[0], s.pos[1]) - 4.6;
  useFrame(({ clock }) => {
    const o = g.current; if (!o) return;
    const t = reduced ? 0.5 : ((clock.elapsedTime * 0.12 + phase) % 2);
    const outbound = t < 1; const u = outbound ? t : 2 - t;
    const d = near + (far - near) * u; const side = outbound ? 0.35 : -0.35;
    o.position.set(Math.cos(a) * d - Math.sin(a) * side, 0, Math.sin(a) * d + Math.cos(a) * side);
    o.rotation.y = Math.atan2(Math.cos(a), Math.sin(a)) + (outbound ? 0 : Math.PI);
  });
  return (<group ref={g}><Suspense fallback={null}><KayTrooper clip={reduced ? 'idle' : 'walk'} team={teamFor(s.officer)} scale={0.8} /></Suspense></group>);
}

/** One runner per station with active work, two when it has three or more; HQ has none. */
export function RudyMarch({ structures, reduced }: { structures: Structure[]; reduced: boolean }) {
  return (<>{structures.filter((s) => s.kind !== 'command' && s.active > 0).flatMap((s) =>
    Array.from({ length: s.active >= 3 ? 2 : 1 }, (_, i) => <Runner key={`${s.id}-${i}`} s={s} phase={i * 0.9 + (s.id.length % 5) * 0.31} reduced={reduced} />))}</>);
}
