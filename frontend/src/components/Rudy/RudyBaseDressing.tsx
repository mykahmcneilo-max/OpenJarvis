// Base compounds and march paths from CC0 KayKit pieces. Drafted by the free local agent.

import { useMemo } from 'react';
import { KayModel } from './RudyKayKit';
import { MilModel, type MilName } from './RudyMilitary';
import type { Structure } from './world-layout';
import { terrainHeightAt } from './grounding';

type Piece = { key: string; url: string; x: number; z: number; rot: number; scale: number; mil?: MilName };

const PROPS = ['props/crate_A_big.gltf', 'props/barrel.gltf', 'props/weaponrack.gltf', 'props/bucket_arrows.gltf', 'props/crate_long_A.gltf', 'props/pallet.gltf', 'props/sack.gltf', 'props/resource_lumber.gltf', 'props/wheelbarrow.gltf', 'props/resource_stone.gltf'];

function seed(text: string) {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

/** Pure: HQ ringed by 5 concrete barriers with a gate gap at index 1; each station gets 3 sandbag trenches on alternate sides; 4 props per station inside the line. */
export function basePieces(structures: Structure[]): Piece[] {
  const out: Piece[] = [];
  for (const s of structures) {
    const hq = s.kind === 'command';
    const ring = hq ? 6.4 : 4.4;
    const h = seed(s.id);
    for (let i = 0; i < 6; i++) {
      if (hq ? i === 1 : i % 2 === 1) continue;
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const mil: MilName = hq ? 'barrier_large' : 'sack_trench_small';
      const url = `military/${mil}`;
      out.push({ key: `${s.id}-w${i}`, url, x: s.pos[0] + Math.cos(a) * ring, z: s.pos[1] + Math.sin(a) * ring, rot: -a + Math.PI / 2, scale: hq ? 3.2 : 2.6, mil });
    }
    if (!hq) {
      for (let i = 0; i < 4; i++) {
        const a = (h % 360) * (Math.PI / 180) + i * 1.3;
        const r = 2.9;
        out.push({ key: `${s.id}-p${i}`, url: PROPS[(h + i * 7) % PROPS.length], x: s.pos[0] + Math.cos(a) * r, z: s.pos[1] + Math.sin(a) * r, rot: a * 2, scale: 1.8 });
      }
    }
  }
  return out;
}

/** A packed-dirt march path from HQ (0,0) to each station. */
export function MarchPaths({ structures }: { structures: Structure[] }) {
  return (
    <>
      {structures.filter((s) => s.kind !== 'command').map((s) => {
        const len = Math.hypot(s.pos[0], s.pos[1]) - 7.5;
        const mid = (Math.hypot(s.pos[0], s.pos[1]) + 6.4 - 4.4) / 2;
        const a = Math.atan2(s.pos[1], s.pos[0]);
        return (
          <mesh key={s.id} position={[Math.cos(a) * mid, 0.02, Math.sin(a) * mid]} rotation={[-Math.PI / 2, 0, -a]} receiveShadow>
            <planeGeometry args={[Math.max(len, 0.5), 1.3]} />
            <meshStandardMaterial color="#c8a46a" roughness={1} />
          </mesh>
        );
      })}
    </>
  );
}

export function RudyBaseDressing({ structures }: { structures: Structure[] }) {
  const pieces = useMemo(() => basePieces(structures), [structures]);
  return (
    <group>
      <MarchPaths structures={structures} />
      {pieces.map((p) => (
        p.mil
          ? <MilModel key={p.key} name={p.mil} size={p.scale} position={[p.x, 0, p.z]} surfaceY={terrainHeightAt(p.x, p.z)} rotation={p.rot} />
          : <KayModel key={p.key} url={p.url} position={[p.x, 0, p.z]} surfaceY={terrainHeightAt(p.x, p.z)} rotation={p.rot} scale={p.scale} />
      ))}
    </group>
  );
}
