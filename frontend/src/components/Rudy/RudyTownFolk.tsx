// Town workers: haulers carry crates along each island's ring street and stop now and then to work, one to three per island
// depending on how many missions there are actually working on that island. They never idle in place while work is open.

import { Suspense, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { BoxGeometry, MeshStandardMaterial, type Group } from 'three';
import { terrainHeightAt } from './grounding-react';
import { ContactShadow } from './RudyContactShadow';
import { RudyGlbAgent } from './RudyGlbAgent';
import { teamColor } from './RudyKayKit';
import type { Street } from './town-layout';
import type { IslandKey } from './island-shape';

const CRATE_GEO = new BoxGeometry(0.9, 0.7, 0.9);
const CRATE_MAT = new MeshStandardMaterial({ color: '#b98c55', roughness: 0.8 });
const SCALE = 2.6;
const SPEED = 3.6;

function Hauler({ street, lens, total, k, n, reduced }: { street: Street; lens: number[]; total: number; k: number; n: number; reduced: boolean }) {
  const g = useRef<Group>(null);
  const crate = useRef<Group>(null);
  const [clip, setClip] = useState<'walk' | 'work'>('walk');
  const st = useRef({ d: (k / n) * total, pause: 0, next: 12 + k * 5 });
  useFrame((_, dt) => {
    const o = g.current; if (!o) return;
    const s = st.current;
    if (s.pause > 0) { s.pause -= dt; if (s.pause <= 0 && clip !== 'walk') setClip('walk'); }
    else if (!reduced) {
      s.d = (s.d + SPEED * dt) % total; s.next -= dt;
      if (s.next <= 0) { s.pause = 2.4; s.next = 14 + k * 4; setClip('work'); }
    }
    const pts = street.pts; let i = 0; while (i < lens.length - 1 && lens[i + 1] < s.d) i++;
    const a = pts[i]; const b = pts[(i + 1) % pts.length]; const seg = lens[i + 1] - lens[i] || 1; const f = (s.d - lens[i]) / seg;
    const x = a[0] + (b[0] - a[0]) * f; const z = a[1] + (b[1] - a[1]) * f;
    o.position.set(x, terrainHeightAt(x, z) + 0.14, z);
    if (s.pause <= 0) o.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]);
    if (crate.current) crate.current.visible = s.pause <= 0;
  });
  return (
    <group ref={g}>
      <ContactShadow radius={1.5} />
      <group ref={crate} position={[0, SCALE * 0.65, SCALE * 0.28]} scale={1.5}><mesh geometry={CRATE_GEO} material={CRATE_MAT} castShadow dispose={null} /></group>
      <Suspense fallback={null}><RudyGlbAgent clip={reduced ? 'idle' : clip} tint={teamColor.blue} scale={SCALE} /></Suspense>
    </group>
  );
}

/** `working` = open working missions per island; each island gets min(3, working) haulers (at least one when anything works there). */
export function RudyTownFolk({ streets, working, reduced }: { streets: Street[]; working: Partial<Record<IslandKey, number>>; reduced: boolean }) {
  const rings = useMemo(() => {
    const byIsland = new Map<IslandKey, Street>();
    for (const s of streets) if (s.closed) byIsland.set(s.island, s); // the outermost ring street wins
    return [...byIsland.values()].map((street) => {
      const lens = [0]; for (let i = 1; i < street.pts.length; i++) lens.push(lens[i - 1] + Math.hypot(street.pts[i][0] - street.pts[i - 1][0], street.pts[i][1] - street.pts[i - 1][1]));
      return { street, lens, total: lens[lens.length - 1] };
    });
  }, [streets]);
  return (
    <>
      {rings.map((r) => {
        const n = Math.min(3, working[r.street.island] ?? 0);
        return Array.from({ length: n }, (_, k) => <Hauler key={`${r.street.island}-${k}-${n}`} street={r.street} lens={r.lens} total={r.total} k={k} n={n} reduced={reduced} />);
      })}
    </>
  );
}
