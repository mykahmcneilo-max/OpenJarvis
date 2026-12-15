// The central city: buildings round HQ and guards on patrol, so the middle of the map is the busiest place on it.
// Missions leave the city along the roads and bridges (RudyMarch) toward the island that owns them.

import { Suspense, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BoxGeometry, MeshStandardMaterial, type Group } from 'three';
import { cityBuildings } from './biome-layout';
import { ContactShadow } from './RudyContactShadow';
import { RudyGlbAgent } from './RudyGlbAgent';
import { KayModel, teamColor } from './RudyKayKit';

const PATROLS = 8;
const PATROL_R = 11.5;
const CRATE_GEO = new BoxGeometry(0.9, 0.7, 0.9);
const CRATE_MAT = new MeshStandardMaterial({ color: '#b98c55', roughness: 0.8 });

function Patrol({ i, reduced }: { i: number; reduced: boolean }) {
  const g = useRef<Group>(null);
  useFrame(({ clock }) => {
    const o = g.current; if (!o) return;
    const a = (i / PATROLS) * Math.PI * 2 + (reduced ? 0 : clock.elapsedTime * 0.1);
    o.position.set(Math.cos(a) * PATROL_R, 0, Math.sin(a) * PATROL_R);
    o.rotation.y = Math.atan2(-Math.sin(a), Math.cos(a)); // facing along the walk
  });
  return (
    <group ref={g}>
      <ContactShadow radius={1.6} />
      {i % 2 === 0 && <mesh geometry={CRATE_GEO} material={CRATE_MAT} position={[0, 2.0, 0.75]} scale={1.5} castShadow dispose={null} />}
      <Suspense fallback={null}><RudyGlbAgent clip={reduced ? 'idle' : 'walk'} tint={teamColor.blue} scale={2.4} /></Suspense>
    </group>
  );
}

export function RudyCity({ reduced }: { reduced: boolean }) {
  const buildings = useMemo(() => cityBuildings(), []);
  return (
    <group>
      {buildings.map((b) => (
        <Suspense key={b.id} fallback={null}>
          <KayModel url={`buildings/building_${b.model}_${b.team}.gltf`} position={[b.pos[0], 0, b.pos[1]]} rotation={b.rot} scale={3.3} />
        </Suspense>
      ))}
      {Array.from({ length: PATROLS }, (_, i) => <Patrol key={i} i={i} reduced={reduced} />)}
    </group>
  );
}
