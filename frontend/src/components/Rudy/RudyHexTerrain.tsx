// Hex island built from CC0 KayKit Medieval Hexagon tiles. Drafted by the free local agent.

import { useMemo } from 'react';
import { KayModel } from './RudyKayKit';
import type { Structure } from './world-layout';

export const HEX_S = 2;
export const HEX_R = 8;

export function hexCenter(q: number, r: number): [number, number] {
  return [(q + r / 2) * Math.sqrt(3) * HEX_S, r * 1.5 * HEX_S];
}

function noise(a: number, b: number): number {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 === 0) return Math.hypot(px - ax, pz - az);
  const t = ((px - ax) * dx + (pz - az) * dz) / len2;
  if (t < 0) return Math.hypot(px - ax, pz - az);
  if (t > 1) return Math.hypot(px - bx, pz - bz);
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

type Piece = {
  key: string;
  url: string;
  x: number;
  z: number;
  rot: number;
  y: number;
  scale: number;
};

/** Pure: which tiles and decorations go where. Tiles stay clear around stations and along the march lines from HQ. */
export function islandPieces(structures: Structure[]): Piece[] {
  const out: Piece[] = [];
  for (let q = -HEX_R; q <= HEX_R; q++) {
    for (let r = -HEX_R; r <= HEX_R; r++) {
      if (Math.abs(q + r) > HEX_R) continue;
      const [x, z] = hexCenter(q, r);
      const n = noise(q, r);
      const edge = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
      const key = `${q},${r}`;
      if (edge === HEX_R) {
        out.push({ key, url: 'tiles/hex_water.gltf', x, z, rot: 0, y: -HEX_S, scale: HEX_S });
        continue;
      }
      out.push({ key, url: 'tiles/hex_grass.gltf', x, z, rot: 0, y: -HEX_S, scale: HEX_S });
      const nearStation = structures.some((s) => Math.hypot(s.pos[0] - x, s.pos[1] - z) < (s.kind === 'command' ? 6 : 4.2));
      const onRoute = structures.some((s) => distToSegment(x, z, 0, 0, s.pos[0], s.pos[1]) < 2.2);
      if (nearStation || onRoute) continue;
      const rot = Math.floor(n * 6) * (Math.PI / 3);
      const deco = (url: string) => out.push({ key: key + 'd', url, x, z, rot, y: 0, scale: HEX_S });
      if (edge === HEX_R - 1 && n < 0.55) deco(`nature/mountain_${'ABC'[Math.floor(n * 3) % 3]}_grass_trees.gltf`);
      else if (n < 0.24) deco(`nature/trees_${n < 0.12 ? 'A' : 'B'}_${['small', 'medium', 'large'][Math.floor(n * 37) % 3]}.gltf`);
      else if (n < 0.31) deco(`nature/hills_${'ABC'[Math.floor(n * 41) % 3]}_trees.gltf`);
      else if (n < 0.35) deco(`nature/rock_single_${'ABCDE'[Math.floor(n * 53) % 5]}.gltf`);
      else if (n < 0.38) deco('props/tent.gltf');
      else if (n < 0.4) deco('props/crate_A_big.gltf');
    }
  }
  return out;
}

export function RudyHexTerrain({ structures }: { structures: Structure[] }) {
  const pieces = useMemo(() => islandPieces(structures), [structures]);
  return (
    <group>
      {pieces.map((p) => (
        <KayModel
          key={p.key + p.url}
          url={p.url}
          position={[p.x, p.y, p.z]}
          rotation={p.rot}
          scale={p.scale}
        />
      ))}
      <KayModel url="nature/cloud_big.gltf" position={[-16, 14, -12]} scale={2.4} />
      <KayModel url="nature/cloud_small.gltf" position={[18, 16, -20]} scale={2.4} />
      <KayModel url="nature/cloud_big.gltf" position={[22, 13, 10]} scale={2} />
    </group>
  );
}
