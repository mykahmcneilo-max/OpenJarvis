// Organic islands: a smooth vertex-coloured ground mesh follows each seeded shore line; CC0 KayKit Medieval Hexagon
// pieces (trees, rocks, hills) are scattered over an internal hex grid, only on dry inland ground.

import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KAYKIT, KayModel } from './RudyKayKit';
import type { Structure } from './world-layout';
import { BRIDGES, ISLANDS, routeTo, type BiomeId, type Vec2Pair } from './biome-layout';
import { islandGround } from './island-mesh';
import { shoreT } from './island-shape';

import { HEX_S, hexCenter, islandAt, TILE_TOP } from './grounding';
export { HEX_S, hexCenter };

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
  tint?: [number, number, number];
  /** Draw with a plain white material instead of the grass texture (snow). */
  flat?: boolean;
};


type Deco = (url: string, tint?: [number, number, number]) => void;
type Look = { ground: [number, number, number]; deco: [number, number, number]; props: (n: number, deco: Deco) => void };
const tree = (n: number) => `nature/trees_${n < 0.12 ? 'A' : 'B'}_${['small', 'medium', 'large'][Math.floor(n * 37) % 3]}.gltf`;
const abc = (n: number, k: number) => 'ABC'[Math.floor(n * k) % 3];
/** Per-biome look: ground multiplier on the grass tile, prop tint and which props scatter (n is the tile's noise 0..1). */
const LOOKS: Record<BiomeId, Look> = {
  // Forest: deep green, dense trees.
  forest: { ground: [0.5, 0.85, 0.45], deco: [0.65, 0.95, 0.6], props: (n, d) => {
    if (n < 0.55) d(`nature/trees_${n < 0.27 ? 'A' : 'B'}_${['medium', 'large', 'large'][Math.floor(n * 37) % 3]}.gltf`);
    else if (n < 0.62) d(`nature/hills_${abc(n, 41)}_trees.gltf`);
    else if (n < 0.66) d(`nature/rock_single_${'ABCDE'[Math.floor(n * 53) % 5]}.gltf`);
  } },
  // Desert and mesa: sand ground, orange mesas, rocks, tents.
  desert: { ground: [1.8, 0.85, 0.38], deco: [1.5, 0.85, 0.55], props: (n, d) => {
    if (n < 0.1) d(`nature/mountain_${abc(n, 31)}.gltf`);
    else if (n < 0.2) d(`nature/hills_${abc(n, 41)}.gltf`);
    else if (n < 0.3) d(`nature/rock_single_${'ABCDE'[Math.floor(n * 53) % 5]}.gltf`);
    else if (n < 0.33) d('props/tent.gltf', [1.4, 1.2, 0.9]);
    else if (n < 0.35) d('props/barrel.gltf', [1.3, 1.1, 0.9]);
  } },
  // Snow and mountains: white ground, bare peaks, frosted pines.
  snow: { ground: [2.7, 3.0, 3.4], deco: [2.0, 2.2, 2.6], props: (n, d) => {
    if (n < 0.2) d(`nature/mountain_${abc(n, 31)}.gltf`);
    else if (n < 0.34) d(tree(n), [1.9, 2.1, 2.4]);
    else if (n < 0.42) d(`nature/hills_${abc(n, 41)}.gltf`);
    else if (n < 0.46) d(`nature/rock_single_${'ABCDE'[Math.floor(n * 53) % 5]}.gltf`);
  } },
  // Coast and harbor: pale beach sand, a few small trees, cargo.
  coast: { ground: [1.05, 1.12, 1.0], deco: [1.0, 1.05, 0.9], props: (n, d) => {
    if (n < 0.12) d(`nature/trees_A_small.gltf`);
    else if (n < 0.18) d(`nature/rock_single_${'ABCDE'[Math.floor(n * 53) % 5]}.gltf`);
    else if (n < 0.22) d('props/crate_A_big.gltf', [1, 1, 1]);
    else if (n < 0.25) d('props/barrel.gltf', [1, 1, 1]);
  } },
};
/** The city: grass worn to packed grey-tan earth, no scatter. */
const CITY_LOOK: Look = { ground: [1.9, 0.95, 1.9], deco: [1, 1, 1], props: () => undefined };

/** Straight road pieces on land that tiles and scatter keep clear: HQ out to each bridge, and each biome's hub out to its stations. */
function roadSegments(structures: Structure[]): Vec2Pair[] {
  const out: Vec2Pair[] = BRIDGES.map((b) => [[0, 0], b.a]);
  for (const s of structures) {
    if (s.kind === 'command' || islandAt(s.pos[0], s.pos[1])?.id === 'city') continue;
    const r = routeTo(s.pos);
    if (r.length === 5) out.push([r[2], r[3]], [r[3], r[4]]);
  }
  return out;
}

/** Pure: which decorations go where, island by island. Scatter stays inland and clear of stations and roads. */
export function islandPieces(structures: Structure[], keepClear: [number, number, number][] = []): Piece[] {
  const out: Piece[] = [];
  const roads = roadSegments(structures);
  ISLANDS.forEach((isl, k) => {
    if (isl.id === 'city') return;
    const R = Math.ceil(isl.radius * 1.3 / (Math.sqrt(3) * HEX_S)); const [cx, cz] = isl.center;
    const look = LOOKS[isl.id as BiomeId];
    for (let q = -R; q <= R; q++) {
      for (let r = -R; r <= R; r++) {
        if (Math.abs(q + r) > R) continue;
        const [hx, hz] = hexCenter(q, r);
        const x = cx + hx; const z = cz + hz;
        if (shoreT(isl.spec, x, z) > 0.74) continue; // flat dry ground only
        const n = noise(q + k * 57, r);
        const key = `${k}:${q},${r}`;
        const nearStation = structures.some((s) => Math.hypot(s.pos[0] - x, s.pos[1] - z) < (s.kind === 'command' ? 6 : 6.5));
        const onRoute = Math.hypot(hx, hz) < 3 || roads.some(([p, e]) => distToSegment(x, z, p[0], p[1], e[0], e[1]) < 2.4);
        if (nearStation || onRoute || keepClear.some(([kx, kz, kr]) => Math.hypot(kx - x, kz - z) < kr + 1.2)) continue;
        const rot = Math.floor(n * 6) * (Math.PI / 3);
        const deco = (url: string, t = look.deco) => out.push({ key: key + 'd', url, x, z, rot, y: TILE_TOP, scale: HEX_S, tint: [t[0] * (0.9 + n * 0.2), t[1] * (0.9 + n * 0.2), t[2] * (0.9 + n * 0.2)] });
        look.props(n, deco);
      }
    }
  });
  return out;
}

/** The smooth ground of one island. Owns and disposes its geometry and material. */
function IslandGround({ index }: { index: number }) {
  const geo = useMemo(() => {
    const m = islandGround(ISLANDS[index].spec);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3)); g.setAttribute('color', new THREE.BufferAttribute(m.colors, 3));
    g.setIndex(new THREE.BufferAttribute(m.indices, 1)); g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }, [index]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  return <mesh geometry={geo} material={mat} receiveShadow frustumCulled={false} />;
}

/** One instanced draw per sub-mesh of a model: hundreds of identical tiles cost a handful of draw calls. */
function InstancedSet({ url, pieces, flat }: { url: string; pieces: Piece[]; flat?: boolean }) {
  const flatMat = useMemo(() => (flat ? new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, metalness: 0 }) : null), [flat]);
  useEffect(() => () => flatMat?.dispose(), [flatMat]);
  const gltf = useLoader(GLTFLoader, KAYKIT + url);
  const parts = useMemo(() => {
    gltf.scene.updateMatrixWorld(true);
    const out: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; local: THREE.Matrix4 }[] = [];
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) out.push({ geometry: m.geometry, material: flatMat ?? m.material, local: m.matrixWorld.clone() });
    });
    return out;
  }, [gltf.scene, flatMat]);
  return <>{parts.map((part, i) => <InstancedPart key={i} part={part} pieces={pieces} />)}</>;
}

function InstancedPart({ part, pieces }: { part: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; local: THREE.Matrix4 }; pieces: Piece[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3(); const sc = new THREE.Vector3(); const col = new THREE.Color();
    pieces.forEach((p, i) => {
      m.compose(pos.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.rot), sc.setScalar(p.scale));
      mesh.setMatrixAt(i, m.multiply(part.local));
      if (p.tint) mesh.setColorAt(i, col.setRGB(p.tint[0], p.tint[1], p.tint[2]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [pieces, part]);
  return <instancedMesh ref={ref} args={[part.geometry, part.material, pieces.length]} castShadow receiveShadow frustumCulled={false} />;
}

export function RudyHexTerrain({ structures, keepClear }: { structures: Structure[]; keepClear?: [number, number, number][] }) {
  const pieces = useMemo(() => islandPieces(structures, keepClear), [structures, keepClear]);
  const groups = useMemo(() => {
    const g = new Map<string, { url: string; flat: boolean; list: Piece[] }>();
    for (const p of pieces) {
      const id = `${p.url}|${p.flat ? 1 : 0}`;
      const e = g.get(id) ?? { url: p.url, flat: !!p.flat, list: [] };
      e.list.push(p); g.set(id, e);
    }
    return [...g.entries()];
  }, [pieces]);
  return (
    <group>
      {ISLANDS.map((_, i) => <IslandGround key={i} index={i} />)}
      {groups.map(([id, g]) => <Suspense key={id} fallback={null}><InstancedSet url={g.url} pieces={g.list} flat={g.flat} /></Suspense>)}
      <KayModel ground={false} url="nature/cloud_big.gltf" position={[-60, 30, -50]} scale={4} />
      <KayModel ground={false} url="nature/cloud_small.gltf" position={[70, 34, -90]} scale={4} />
      <KayModel ground={false} url="nature/cloud_big.gltf" position={[90, 28, 60]} scale={3.6} />
      <KayModel ground={false} url="nature/cloud_small.gltf" position={[-110, 32, 70]} scale={3.6} />
    </group>
  );
}
