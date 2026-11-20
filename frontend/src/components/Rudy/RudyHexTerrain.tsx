// Hex island built from CC0 KayKit Medieval Hexagon tiles. Drafted by the free local agent.

import { Suspense, useLayoutEffect, useMemo, useRef } from 'react';
import { useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KAYKIT, KayModel } from './RudyKayKit';
import type { Structure } from './world-layout';

export const HEX_S = 2;
export const HEX_R = 14; // WorldBox-scale island (was 8); terrain is instanced so size stays cheap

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

/** One instanced draw per sub-mesh of a model: hundreds of identical tiles cost a handful of draw calls. */
function InstancedSet({ url, pieces }: { url: string; pieces: Piece[] }) {
  const gltf = useLoader(GLTFLoader, KAYKIT + url);
  const parts = useMemo(() => {
    gltf.scene.updateMatrixWorld(true);
    const out: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; local: THREE.Matrix4 }[] = [];
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) out.push({ geometry: m.geometry, material: m.material, local: m.matrixWorld.clone() });
    });
    return out;
  }, [gltf.scene]);
  return <>{parts.map((part, i) => <InstancedPart key={i} part={part} pieces={pieces} />)}</>;
}

function InstancedPart({ part, pieces }: { part: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; local: THREE.Matrix4 }; pieces: Piece[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const up = new THREE.Vector3(0, 1, 0);
    pieces.forEach((p, i) => {
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.rot), new THREE.Vector3(p.scale, p.scale, p.scale));
      mesh.setMatrixAt(i, m.clone().multiply(part.local));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [pieces, part]);
  return <instancedMesh ref={ref} args={[part.geometry, part.material, pieces.length]} castShadow receiveShadow frustumCulled={false} />;
}

export function RudyHexTerrain({ structures }: { structures: Structure[] }) {
  const pieces = useMemo(() => islandPieces(structures), [structures]);
  const byUrl = useMemo(() => {
    const g = new Map<string, Piece[]>();
    for (const p of pieces) g.set(p.url, [...(g.get(p.url) ?? []), p]);
    return [...g.entries()];
  }, [pieces]);
  return (
    <group>
      {byUrl.map(([url, list]) => <Suspense key={url} fallback={null}><InstancedSet url={url} pieces={list} /></Suspense>)}
      <KayModel url="nature/cloud_big.gltf" position={[-30, 22, -24]} scale={3.4} />
      <KayModel url="nature/cloud_small.gltf" position={[34, 26, -38]} scale={3.4} />
      <KayModel url="nature/cloud_big.gltf" position={[40, 20, 18]} scale={3} />
    </group>
  );
}
