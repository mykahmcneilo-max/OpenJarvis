// Base compounds and march paths from CC0 KayKit pieces. Drafted by the free local agent.

import { useMemo } from 'react';
import { KayModel } from './RudyKayKit';
import { MilModel, type MilName } from './RudyMilitary';
import type { Structure, Vec2 } from './world-layout';
import { BRIDGES, routeTo } from './biome-layout';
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

type Road = { key: string; mid: Vec2; len: number; angle: number };
/** Packed-dirt road pieces: HQ out to each bridge, then each island's hub out to its stations. The bridges carry their own deck. */
export function roadPieces(structures: Structure[]): Road[] {
  const seen = new Map<string, Road>();
  const add = (p: Vec2, q: Vec2, trimA: number, trimB: number) => {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) - trimA - trimB;
    if (len < 0.5) return;
    const ang = Math.atan2(q[1] - p[1], q[0] - p[0]); const m = trimA + len / 2;
    seen.set(`${p}|${q}`, { key: `${p}|${q}`, mid: [p[0] + Math.cos(ang) * m, p[1] + Math.sin(ang) * m], len, angle: ang });
  };
  for (const b of BRIDGES) add([0, 0], b.a, 7.5, 0);
  for (const s of structures) {
    if (s.kind === 'command') continue;
    const r = routeTo(s.pos);
    if (r.length === 5) { add(r[2], r[3], 0, 0); add(r[3], r[4], 0, 4.4); }
  }
  return [...seen.values()];
}

export function MarchPaths({ structures }: { structures: Structure[] }) {
  const roads = useMemo(() => roadPieces(structures), [structures]);
  return (
    <>
      {roads.map((r) => (
        <mesh key={r.key} position={[r.mid[0], 0.02, r.mid[1]]} rotation={[-Math.PI / 2, 0, -r.angle]} receiveShadow>
          <planeGeometry args={[r.len, 1.3]} />
          <meshStandardMaterial color="#c8a46a" roughness={1} />
        </mesh>
      ))}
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
