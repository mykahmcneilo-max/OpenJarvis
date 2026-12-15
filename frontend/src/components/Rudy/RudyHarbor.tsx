// Harbor: long-running missions at sea as ships (Sketch v3 Harbor and Airfield). CC0 Quaternius models. Drafted by the free local agent.

import { Suspense, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import type * as THREE from 'three';
import { MilModel } from './RudyMilitary';
import { Label, type Hover } from './rudy-3d-kit';
import { PIER_POS, type Ship } from './harbor-layout';
import { terrainHeightAt, WATER_TOP } from './grounding';

function ShipView({ ship, reduced, onHover, onPick }: { ship: Ship; reduced: boolean; onHover: (h: Hover) => void; onPick: () => void }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const o = g.current; if (!o || reduced) return;
    const t = clock.elapsedTime + ship.id.length;
    o.position.y = 0.05 + Math.sin(t * 1.3) * 0.08;
    o.rotation.z = Math.sin(t * 0.9) * 0.04;
  });
  return (
    <group position={[ship.pos[0], WATER_TOP, ship.pos[1]]} rotation={[0, -ship.heading, 0]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'unit', id: ship.id }); }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}>
      <group ref={g}><Suspense fallback={null}><MilModel name="small_ship" size={3.6} /></Suspense></group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}><ringGeometry args={[2.0, 2.2, 32]} /><meshBasicMaterial color="#9fd8ff" transparent opacity={0.45} /></mesh>
      <Label text={ship.mission.playbook} sub={`at sea ${ship.ageMin} min · ${ship.mission.status}`} position={[0, 3.2, 0]} scale={[3.2, 0.8]} />
    </group>
  );
}

/** Always-moored boats beside the pier so the harbor reads even with no long-running missions. */
const MOORED: [number, number, number][] = [[3, -9, 1.2], [4, 9, 1.9], [8, -17, 1.5]];

export function RudyHarbor({ ships, reduced, onHover, onPick }: { ships: Ship[]; reduced: boolean; onHover: (h: Hover) => void; onPick: (id: string) => void }) {
  return (<>
    <Suspense fallback={null}>
      <MilModel name="pier" size={5} position={[PIER_POS[0], 0, PIER_POS[1]]} surfaceY={terrainHeightAt(...PIER_POS)} rotation={Math.PI / 2} />
      {MOORED.map((m, i) => <MilModel key={i} name="small_ship" size={3.2} position={[PIER_POS[0] + m[0], 0, PIER_POS[1] + m[1]]} surfaceY={WATER_TOP} rotation={m[2]} />)}
    </Suspense>
    {ships.map((s) => <ShipView key={s.id} ship={s} reduced={reduced} onHover={onHover} onPick={() => onPick(s.id)} />)}
  </>);
}
