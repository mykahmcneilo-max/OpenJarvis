// Handoff runners: knights carrying work between HQ and each active station. Drafted by the free local agent.

import { Suspense, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { deckLift, makeRoute, pointAlong, routeTo, type Route } from './biome-layout';
import { MilAnimated, MilModel } from './RudyMilitary';
import type { Structure } from './world-layout';

const SPEED = 8; // world units per second
const SCRATCH: number[] = [0, 0, 0, 0];

/** A convoy shuttling along its station's route (road, bridge, island road), standing on the deck while on the bridge. */
function Runner({ route, phase, reduced, tank }: { route: Route; phase: number; reduced: boolean; tank: boolean }) {
  const g = useRef<THREE.Group>(null);
  const near = 9; const far = Math.max(near + 1, route.total - 4.6); const span = far - near;
  useFrame(({ clock }) => {
    const o = g.current; if (!o) return;
    const c = reduced ? span * 0.5 : (clock.elapsedTime * SPEED + phase * span) % (2 * span);
    const outbound = c < span; const d = near + (outbound ? c : 2 * span - c);
    const p = pointAlong(route, d, SCRATCH); const side = outbound ? 0.35 : -0.35;
    o.position.set(p[0] - p[3] * side, deckLift(route, d), p[1] + p[2] * side);
    o.rotation.y = Math.atan2(p[2], p[3]) + (outbound ? 0 : Math.PI);
  });
  return (<group ref={g}><Suspense fallback={null}>{tank ? <MilAnimated name="tank" clip={reduced ? 'Idle' : 'Tank_Forward'} size={2.4} /> : <MilModel name="truck" size={2.1} />}</Suspense></group>);
}

/** One supply truck per station with active work; the busiest station's route (long-running work) gets a tank. HQ has none. */
export function RudyMarch({ structures, reduced }: { structures: Structure[]; reduced: boolean }) {
  const busy = useMemo(() => structures.filter((s) => s.kind !== 'command' && s.active > 0)
    .map((s) => ({ s, route: makeRoute(routeTo(s.pos)) })), [structures]);
  // Busier stations get more convoys leaving the city (up to 3), spaced along the road.
  const top = busy.reduce<Structure | null>((m, { s }) => (!m || s.active > m.active ? s : m), null);
  return (<>{busy.flatMap(({ s, route }) => Array.from({ length: Math.min(3, s.active) }, (_, k) => (
    <Runner key={`${s.id}-${k}`} route={route} tank={k === 0 && s === top && s.active >= 3} phase={(s.id.length % 5) * 0.31 + k * 0.66} reduced={reduced} />)))}</>);
}
