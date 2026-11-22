// The central city: buildings round HQ and guards on patrol, so the middle of the map is the busiest place on it.
// Missions leave the city along the roads (RudyMarch) toward the biome that owns them.

import { Suspense, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { cityBuildings } from './biome-layout';
import { ContactShadow } from './RudyContactShadow';
import { RudyGlbAgent } from './RudyGlbAgent';
import { KayModel, teamColor } from './RudyKayKit';
import type { Structure } from './world-layout';

const PATROLS = 8;
const PATROL_R = 8.6;

function Patrol({ i, reduced }: { i: number; reduced: boolean }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const o = g.current; if (!o) return;
    const a = (i / PATROLS) * Math.PI * 2 + (reduced ? 0 : clock.elapsedTime * 0.1);
    o.position.set(Math.cos(a) * PATROL_R, 0, Math.sin(a) * PATROL_R);
    o.rotation.y = Math.atan2(-Math.sin(a), Math.cos(a)); // facing along the walk
  });
  return (
    <group ref={g}>
      <ContactShadow radius={0.9} />
      <Suspense fallback={null}><RudyGlbAgent clip={reduced ? 'idle' : 'walk'} tint={teamColor.blue} scale={1.3} /></Suspense>
    </group>
  );
}

export function RudyCity({ structures, reduced }: { structures: Structure[]; reduced: boolean }) {
  const buildings = useMemo(() => cityBuildings(structures.map((s) => s.pos)), [structures]);
  return (
    <group>
      {buildings.map((b) => (
        <Suspense key={b.id} fallback={null}>
          <KayModel url={`buildings/building_${b.model}_${b.team}.gltf`} position={[b.pos[0], 0, b.pos[1]]} rotation={b.rot} scale={2.4} />
        </Suspense>
      ))}
      {Array.from({ length: PATROLS }, (_, i) => <Patrol key={i} i={i} reduced={reduced} />)}
    </group>
  );
}
