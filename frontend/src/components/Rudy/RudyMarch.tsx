// Handoff runners: knights carrying work between HQ and each active station. Drafted by the free local agent.

import { Suspense, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { MilAnimated, MilModel } from './RudyMilitary';
import type { Structure } from './world-layout';

function Runner({ s, phase, reduced, tank }: { s: Structure; phase: number; reduced: boolean; tank: boolean }) {
  const g = useRef<THREE.Group>(null);
  const a = Math.atan2(s.pos[1], s.pos[0]);
  const near = 13; const far = Math.hypot(s.pos[0], s.pos[1]) - 4.6;
  useFrame(({ clock }) => {
    const o = g.current; if (!o) return;
    const t = reduced ? 0.5 : ((clock.elapsedTime * 0.12 + phase) % 2);
    const outbound = t < 1; const u = outbound ? t : 2 - t;
    const d = near + (far - near) * u; const side = outbound ? 0.35 : -0.35;
    o.position.set(Math.cos(a) * d - Math.sin(a) * side, 0, Math.sin(a) * d + Math.cos(a) * side);
    o.rotation.y = Math.atan2(Math.cos(a), Math.sin(a)) + (outbound ? 0 : Math.PI);
  });
  return (<group ref={g}><Suspense fallback={null}>{tank ? <MilAnimated name="tank" clip={reduced ? 'Idle' : 'Tank_Forward'} size={2.4} /> : <MilModel name="truck" size={2.1} />}</Suspense></group>);
}

/** One supply truck per station with active work; the busiest station's route (long-running work) gets a tank. HQ has none. */
export function RudyMarch({ structures, reduced }: { structures: Structure[]; reduced: boolean }) {
  const busy = structures.filter((s) => s.kind !== 'command' && s.active > 0);
  // Busier stations get more convoys leaving the city (up to 3), spaced along the road.
  const top = busy.reduce<Structure | null>((m, s) => (!m || s.active > m.active ? s : m), null);
  return (<>{busy.flatMap((s) => Array.from({ length: Math.min(3, s.active) }, (_, k) => (
    <Runner key={`${s.id}-${k}`} s={s} tank={k === 0 && s === top && s.active >= 3} phase={(s.id.length % 5) * 0.31 + k * 0.66} reduced={reduced} />)))}</>);
}
