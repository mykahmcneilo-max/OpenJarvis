// RUDY Town (2026-12-15): the world is one walkable town. Command HQ in the middle of a plaza, nine function
// buildings round a ring road, and every bot path-walks the roads between the buildings its mission needs:
// it goes in a door (and the door lights up), works inside, comes out, runs errands, and heads home.
// Building models: scripts/rudy/build_town_buildings.py (Blender) -> public/rudy/models/town/*.glb.

import { memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useLoader, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { RudyMission } from '../../lib/rudy-feed';
import { RudyGlbAgent, type AgentClip } from './RudyGlbAgent';
import { ContactShadow } from './RudyContactShadow';
import { RudyCloudGuardian } from './RudyCloudGuardian';
import { Label, type Hover } from './rudy-3d-kit';
import {
  BUILDINGS, GUARDIAN, ROAD, SPOKES, buildGraph, hashId, itinerary, lots, standSpot, walkPath,
  type BuildingId, type Graph, type Lot, type Stop, type V2,
  stepAlong,
} from './town-plan';

export const TOWN_HOME_CAM: [number, number, number] = [0, 84, 96];
const BOT_SCALE = 1.42;     // RudyGlbAgent scale: the hero trooper is ~2.6 tall at 1x
/** User 2026-12-15: "make the bots bigger so i can see them working". Toy scale: bots ~4.2 tall beside 3.4 doors. */
export const BOT_GROW = 1.6;
const WALK = 4.5;           // units per second (user 2026-12-15: "slow their walking speed"; was 8.5)
const WALK_PACE = 0.6;      // leg animation speed to match the slower walk (1 = the clip's own speed)
const ENTER_SECS = 0.45;    // shrink-in-the-doorway time

/** Live count of bots inside each building (written by bots, read by doors and the building card). */
export const inside = new Map<BuildingId, number>();
const bump = (id: BuildingId, d: number) => inside.set(id, Math.max(0, (inside.get(id) ?? 0) + d));

// ---------------------------------------------------------------- ground, roads, plaza
const ASPHALT = '#3d4148';
const PAVING = '#cbbd98';
const GRASS = '#7f9a55';

function Ground({ lotList }: { lotList: Lot[] }) {
  const dashes = useMemo(() => {
    const n = 48; const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const out: THREE.Matrix4[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
      out.push(m.clone().compose(new THREE.Vector3(Math.sin(a) * ROAD.ring, 0.07, Math.cos(a) * ROAD.ring), q, new THREE.Vector3(1.8, 0.02, 0.35)));
    }
    return out;
  }, []);
  const dashRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => { dashes.forEach((m, i) => dashRef.current?.setMatrixAt(i, m)); if (dashRef.current) dashRef.current.instanceMatrix.needsUpdate = true; }, [dashes]);
  const half = ROAD.width / 2;
  return (
    <group>
      {/* town island: grass with a sandy shore */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.25, 0]} receiveShadow><circleGeometry args={[86, 72]} /><meshStandardMaterial color="#d8c79c" roughness={1} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow><circleGeometry args={[80, 72]} /><meshStandardMaterial color={GRASS} roughness={1} /></mesh>
      {/* ring road with curbs and a dashed centre line */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} receiveShadow><ringGeometry args={[ROAD.ring - half - 0.5, ROAD.ring + half + 0.5, 96]} /><meshStandardMaterial color={PAVING} roughness={0.95} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]} receiveShadow><ringGeometry args={[ROAD.ring - half, ROAD.ring + half, 96]} /><meshStandardMaterial color={ASPHALT} roughness={0.9} /></mesh>
      <instancedMesh ref={dashRef} args={[undefined, undefined, dashes.length]}><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial color="#f0e2b0" roughness={0.8} /></instancedMesh>
      {/* plaza round HQ */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]} receiveShadow><circleGeometry args={[ROAD.plaza + 1.5, 64]} /><meshStandardMaterial color={PAVING} roughness={0.95} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}><ringGeometry args={[ROAD.plaza + 0.6, ROAD.plaza + 1.2, 64]} /><meshStandardMaterial color="#a89a78" roughness={0.95} /></mesh>
      {/* four spokes from the plaza to the ring, plus the gate road out front */}
      {SPOKES.map((d) => {
        const a = (d * Math.PI) / 180; const len = ROAD.ring - ROAD.plaza; const mid = (ROAD.ring + ROAD.plaza) / 2;
        return <mesh key={d} rotation={[-Math.PI / 2, 0, a]} position={[Math.sin(a) * mid, 0.045, Math.cos(a) * mid]} receiveShadow>
          <planeGeometry args={[ROAD.width, len]} /><meshStandardMaterial color={ASPHALT} roughness={0.9} /></mesh>;
      })}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.045, (ROAD.ring + 80) / 2]} receiveShadow><planeGeometry args={[ROAD.width, 80 - ROAD.ring]} /><meshStandardMaterial color={ASPHALT} roughness={0.9} /></mesh>
      {/* driveways from the ring to each door */}
      {lotList.filter((l) => l.id !== 'hq').map((l) => {
        const a = (l.angle * Math.PI) / 180; const r0 = ROAD.ring + half; const r1 = Math.hypot(l.door[0], l.door[1]);
        const mid = (r0 + r1) / 2;
        return <mesh key={l.id} rotation={[-Math.PI / 2, 0, a]} position={[l.door[0] - Math.sin(a) * (r1 - mid), 0.035, l.door[1] - Math.cos(a) * (r1 - mid)]} receiveShadow>
          <planeGeometry args={[3.2, r1 - r0 + 1]} /><meshStandardMaterial color={PAVING} roughness={0.95} /></mesh>;
      })}
    </group>
  );
}

/** Trees and street lamps; one instanced mesh each so the town stays cheap to draw. */
function Dressing({ lotList }: { lotList: Lot[] }) {
  const { trees, lamps } = useMemo(() => {
    const t: [number, number, number][] = []; const l: [number, number][] = [];
    const clear = (x: number, z: number) => lotList.every((lot) => Math.hypot(lot.pos[0] - x, lot.pos[1] - z) > 12)
      && Math.hypot(GUARDIAN.pos[0] - x, GUARDIAN.pos[1] - z) > GUARDIAN.clear
      && Math.abs(Math.hypot(x, z) - ROAD.ring) > ROAD.width && !(Math.abs(x) < 6 && z > ROAD.ring);
    for (let i = 0; i < 140; i++) {
      const a = (i * 137.5 * Math.PI) / 180; const r = 40 + ((i * 7919) % 37);
      const x = Math.sin(a) * r; const z = Math.cos(a) * r;
      if (r < 78 && clear(x, z)) t.push([x, z, 0.8 + ((i * 31) % 7) / 10]);
    }
    for (let i = 0; i < 24; i++) {
      const a = ((i + 0.5) / 24) * Math.PI * 2; const r = ROAD.ring - ROAD.width / 2 - 1.2;
      l.push([Math.sin(a) * r, Math.cos(a) * r]);
    }
    return { trees: t, lamps: l };
  }, [lotList]);
  const trunk = useRef<THREE.InstancedMesh>(null); const crown = useRef<THREE.InstancedMesh>(null);
  const post = useRef<THREE.InstancedMesh>(null); const bulb = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion();
    trees.forEach(([x, z, s], i) => {
      trunk.current?.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0.8 * s, z), q, new THREE.Vector3(s, s, s)));
      crown.current?.setMatrixAt(i, m.compose(new THREE.Vector3(x, 2.6 * s, z), q, new THREE.Vector3(s, s * 1.15, s)));
    });
    lamps.forEach(([x, z], i) => {
      post.current?.setMatrixAt(i, m.compose(new THREE.Vector3(x, 1.8, z), q, new THREE.Vector3(1, 1, 1)));
      bulb.current?.setMatrixAt(i, m.compose(new THREE.Vector3(x, 3.7, z), q, new THREE.Vector3(1, 1, 1)));
    });
    for (const r of [trunk, crown, post, bulb]) if (r.current) r.current.instanceMatrix.needsUpdate = true;
  }, [trees, lamps]);
  return (
    <group>
      <instancedMesh ref={trunk} args={[undefined, undefined, trees.length]} castShadow><cylinderGeometry args={[0.22, 0.3, 1.6, 7]} /><meshStandardMaterial color="#5c3a22" roughness={0.9} /></instancedMesh>
      <instancedMesh ref={crown} args={[undefined, undefined, trees.length]} castShadow><icosahedronGeometry args={[1.5, 1]} /><meshStandardMaterial color="#4c7a36" roughness={0.9} flatShading /></instancedMesh>
      <instancedMesh ref={post} args={[undefined, undefined, lamps.length]} castShadow><cylinderGeometry args={[0.08, 0.1, 3.6, 6]} /><meshStandardMaterial color="#2d3239" roughness={0.5} metalness={0.5} /></instancedMesh>
      <instancedMesh ref={bulb} args={[undefined, undefined, lamps.length]}><boxGeometry args={[0.4, 0.3, 0.4]} /><meshStandardMaterial color="#ffcf7a" emissive="#ffb850" emissiveIntensity={1.6} /></instancedMesh>
    </group>
  );
}

/** The town gate on the front road: two pillars and a sign. */
function Gate() {
  const z = ROAD.ring + 14;
  return (
    <group position={[0, 0, z]}>
      {[-5, 5].map((x) => <group key={x} position={[x, 0, 0]}>
        <mesh position={[0, 3, 0]} castShadow><boxGeometry args={[1.4, 6, 1.4]} /><meshStandardMaterial color="#6f6c66" roughness={0.9} /></mesh>
        <mesh position={[0, 6.4, 0]}><boxGeometry args={[1.8, 0.6, 1.8]} /><meshStandardMaterial color="#2d3239" roughness={0.5} /></mesh>
        <mesh position={[0, 7.0, 0]}><sphereGeometry args={[0.35, 12, 8]} /><meshStandardMaterial color="#ff3a2a" emissive="#ff2a1a" emissiveIntensity={3} /></mesh>
      </group>)}
      <mesh position={[0, 5.6, 0]} castShadow><boxGeometry args={[11.4, 1.6, 0.5]} /><meshStandardMaterial color="#3e4a28" roughness={0.8} /></mesh>
      <Label text="RUDY TOWN" sub="Every building is a job · click one" position={[0, 5.6, 0.4]} scale={[9, 1.9]} />
    </group>
  );
}

// ---------------------------------------------------------------- buildings
const URL = (id: BuildingId) => `/rudy/models/town/${id}.glb`;
const SMOKE_GEO = new THREE.IcosahedronGeometry(0.6, 0);

function Smoke({ at, reduced }: { at: THREE.Vector3; reduced: boolean }) {
  const puffs = useRef<THREE.Mesh[]>([]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#e9e4da', roughness: 1, transparent: true, opacity: 0.7, flatShading: true }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(({ clock }) => {
    puffs.current.forEach((p, i) => {
      if (!p) return;
      const u = reduced ? 0.3 : ((clock.elapsedTime * 0.35 + i / 4) % 1);
      p.position.set(at.x + Math.sin(u * 6 + i) * 0.4, at.y + u * 4.5, at.z + u * 1.2);
      p.scale.setScalar(0.5 + u * 1.6);
      p.visible = !reduced || i === 0;
    });
    mat.opacity = 0.55;
  });
  return <>{[0, 1, 2, 3].map((i) => <mesh key={i} ref={(m) => { if (m) puffs.current[i] = m; }} geometry={SMOKE_GEO} material={mat} />)}</>;
}

type Rig = { spinY: THREE.Object3D[]; spinZ: THREE.Object3D[]; flags: THREE.Object3D[]; doorMats: THREE.MeshStandardMaterial[]; screens: THREE.MeshStandardMaterial[]; smoke: THREE.Vector3[] };

function BuildingModel({ id, reduced }: { id: BuildingId; reduced: boolean }) {
  const gltf = useLoader(GLTFLoader, URL(id));
  const { scene, rig } = useMemo(() => {
    const s = gltf.scene.clone(true);
    const r: Rig = { spinY: [], spinZ: [], flags: [], doorMats: [], screens: [], smoke: [] };
    s.updateMatrixWorld(true);
    s.traverse((o) => {
      if (o.name.startsWith('SpinY_')) r.spinY.push(o);
      else if (o.name.startsWith('SpinZ_')) r.spinZ.push(o);
      else if (o.name.startsWith('Flag_')) r.flags.push(o);
      else if (o.name.startsWith('Smoke_')) r.smoke.push(o.position.clone());
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true; mesh.receiveShadow = true;
      const own = (mm: THREE.Material) => {
        const m = (mm as THREE.MeshStandardMaterial).clone();
        if (m.name === 'RT_Glow_Door') r.doorMats.push(m);
        if (m.name === 'RT_Glow_Screen') r.screens.push(m);
        return m;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
    });
    return { scene: s, rig: r };
  }, [gltf.scene]);
  useEffect(() => () => scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => m.dispose());
  }), [scene]);
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    if (!reduced) {
      for (const o of rig.spinY) o.rotation.y += dt * (o.name.includes('Search') ? 0.9 : o.name.includes('Globe') ? 0.5 : 0.7);
      for (const o of rig.spinZ) o.rotation.z += dt * (o.name.includes('Blades') ? 1.6 : 0.5);
      for (const o of rig.flags) o.rotation.z = Math.sin(t * 2.2 + o.id) * 0.06;
      for (const o of rig.flags) o.rotation.y = Math.sin(t * 1.3 + o.id) * 0.18;
    }
    const n = inside.get(id) ?? 0;
    for (const m of rig.doorMats) m.emissiveIntensity = n ? 2.6 + Math.sin(t * 4) * 0.5 : 0.25;
    for (const m of rig.screens) m.emissiveIntensity = reduced ? 2 : 1.6 + Math.sin(t * 2.6) * 0.6;
  });
  return <>
    <primitive object={scene} />
    {rig.smoke.map((p, i) => <Smoke key={i} at={p} reduced={reduced} />)}
  </>;
}

function Building({ lot, hovered, picked, count, onHover, onPick, reduced }: {
  lot: Lot; hovered: boolean; picked: boolean; count: number; reduced: boolean;
  onHover: (id: BuildingId | null) => void; onPick: (id: BuildingId) => void;
}) {
  const spec = BUILDINGS[lot.id];
  const { gl } = useThree();
  const r = lot.id === 'hq' ? 11.5 : 9.5;
  return (
    <group position={[lot.pos[0], 0, lot.pos[1]]} rotation={[0, lot.rot, 0]}>
      <mesh position={[0, spec.height / 2, 0]} material={HIT_MAT} dispose={null}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover(lot.id); gl.domElement.style.cursor = 'pointer'; }}
        onPointerOut={() => { onHover(null); gl.domElement.style.cursor = ''; }}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(lot.id); }}>
        <boxGeometry args={[r * 1.5, spec.height, r * 1.5]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
        <ringGeometry args={[r, r + 0.5, 48]} />
        <meshBasicMaterial color={spec.accent} transparent opacity={picked ? 0.95 : hovered ? 0.75 : 0} depthWrite={false} />
      </mesh>
      <Suspense fallback={<mesh position={[0, 3, 0]}><boxGeometry args={[10, 6, 10]} /><meshStandardMaterial color="#8a8578" /></mesh>}>
        <BuildingModel id={lot.id} reduced={reduced} />
      </Suspense>
      {(hovered || picked) && <Label text={spec.name.toUpperCase()} sub={`${spec.job}${count ? ` · ${count} bot${count === 1 ? '' : 's'}` : ''}`}
        position={[0, spec.height + 2.5, 0]} scale={[13, 3.2]} />}
    </group>
  );
}

// ---------------------------------------------------------------- bots
type Mode = 'walk' | 'stay';
const CRATE_GEO = new THREE.BoxGeometry(0.8, 0.6, 0.8);
const CRATE_MAT = new THREE.MeshStandardMaterial({ color: '#b98c55', roughness: 0.8 });
const HIT_GEO = new THREE.CylinderGeometry(1.0, 1.0, 2.8, 8);
const HIT_MAT = new THREE.MeshBasicMaterial({ visible: false });
const SEL_GEO = new THREE.RingGeometry(0.95, 1.2, 32);
const MARK_GEO = new THREE.OctahedronGeometry(0.32, 0);
const markMats = new Map<string, THREE.MeshStandardMaterial>();
const markMat = (c: string) => {
  if (!markMats.has(c)) markMats.set(c, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.6, roughness: 0.3 }));
  return markMats.get(c)!;
};

const TownBot = memo(function TownBot({ mission, graph, lotBy, selected, onHover, onPick, reduced }: {
  mission: RudyMission; graph: Graph; lotBy: Map<BuildingId, Lot>; selected: boolean; reduced: boolean;
  onHover: (h: Hover) => void; onPick: (id: string) => void;
}) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const crate = useRef<THREE.Mesh>(null);
  const mark = useRef<THREE.Mesh>(null);
  const [clip, setClip] = useState<AgentClip>('idle');
  const stops = useMemo(() => itinerary(mission), [mission.status, mission.department, mission.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = hashId(mission.id);
  const lane = ((h % 5) - 2) * 0.55 * BOT_GROW;
  const slot = h % 15;
  const tint = BUILDINGS[stops[0].at].accent;
  const S = useRef<{ i: number; mode: Mode; path: V2[]; seg: number; left: number; at: BuildingId; inside: boolean; shrink: number; carry: boolean }>(null!);
  const spotOf = (stop: Stop): V2 => standSpot(lotBy.get(stop.at)!, slot);
  const doorOf = (b: BuildingId): V2 => lotBy.get(b)!.door;

  const setInside = (v: boolean) => {
    const s = S.current;
    if (s.inside === v) return;
    bump(s.at, v ? 1 : -1);
    s.inside = v;
  };

  // First placement: already at the first stop. Later itinerary changes: walk there from wherever the bot is.
  useLayoutEffect(() => {
    const g = root.current; if (!g) return;
    const first = stops[0];
    if (!S.current) {
      const p = first.inside && !selected ? doorOf(first.at) : spotOf(first);
      g.position.set(p[0], 0, p[1]);
      S.current = { i: 0, mode: 'stay', path: [], seg: 0, left: first.secs * (0.3 + (h % 10) / 14), at: first.at, inside: false, shrink: first.inside ? 0 : 1, carry: false };
      if (first.inside && !reduced) setInside(true); else S.current.shrink = 1;
      return;
    }
    goTo(0);
  }, [stops]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { if (S.current?.inside) bump(S.current.at, -1); }, []);

  function goTo(i: number) {
    const s = S.current; const g = root.current; if (!s || !g) return;
    const prev = s.at; const next = stops[i];
    setInside(false);
    s.shrink = Math.min(s.shrink, 1);
    const route = prev === next.at ? [] : walkPath(graph, prev, next.at, lane);
    const end = next.inside ? doorOf(next.at) : spotOf(next);
    s.path = [[g.position.x, g.position.z], ...route.slice(prev === next.at ? 0 : 1, -1), doorOf(next.at), end];
    s.carry = mission.status === 'working' && i === 2 && next.at !== 'mess';
    s.seg = 0; s.i = i; s.mode = 'walk'; s.at = next.at;
  }

  useFrame((_, dt) => {
    const s = S.current; const g = root.current; if (!s || !g || !body.current) return;
    const stop = stops[s.i];
    let want: AgentClip = stop.act === 'cheer' ? 'done' : stop.act;
    if (reduced) {
      const p = spotOf(stops[0]); g.position.set(p[0], 0, p[1]); body.current.scale.setScalar(1);
      if (clip !== 'idle') setClip('idle'); return;
    }
    if (s.mode === 'walk') {
      want = 'walk';
      const r = stepAlong([g.position.x, g.position.z], s.path, s.seg, WALK * Math.min(dt, 0.25));
      g.position.x = r.pos[0]; g.position.z = r.pos[1]; s.seg = r.seg;
      if (r.heading !== null) {
        const dy = Math.atan2(Math.sin(r.heading - g.rotation.y), Math.cos(r.heading - g.rotation.y));
        g.rotation.y += dy * Math.min(1, dt * 10);
      }
      if (s.seg >= s.path.length) { s.mode = 'stay'; s.left = stop.secs; }
    } else {
      s.left -= dt;
      if (stop.inside && !selected) {
        // Walk into the doorway, shrink away, and count as inside.
        s.shrink = Math.max(0, s.shrink - dt / ENTER_SECS);
        if (s.shrink === 0) setInside(true);
        const lot = lotBy.get(stop.at)!; const yaw = Math.atan2(lot.pos[0] - lot.door[0], lot.pos[1] - lot.door[1]);
        g.rotation.y = yaw;
      } else {
        setInside(false);
        s.shrink = Math.min(1, s.shrink + dt / ENTER_SECS);
        const lot = lotBy.get(stop.at)!; const yaw = Math.atan2(lot.door[0] - g.position.x, lot.door[1] - g.position.z);
        const dy = Math.atan2(Math.sin(yaw - g.rotation.y), Math.cos(yaw - g.rotation.y));
        if (stop.act !== 'idle') g.rotation.y += dy * Math.min(1, dt * 4);
      }
      if (s.left <= 0) goTo((s.i + 1) % stops.length);
    }
    if (s.mode === 'walk') s.shrink = Math.min(1, s.shrink + dt / ENTER_SECS);
    body.current.scale.setScalar(Math.max(0.001, s.shrink));
    body.current.visible = s.shrink > 0.02;
    if (crate.current) crate.current.visible = s.carry && s.mode === 'walk';
    if (mark.current) { mark.current.rotation.y += dt * 2.4; mark.current.position.y = 3.3 + Math.sin(mark.current.rotation.y * 1.3) * 0.12; }
    if (want !== clip) setClip(want);
  });

  return (
    <group ref={root}>
      <group ref={body}><group scale={BOT_GROW}>
        {/* Pointer events live on this invisible cylinder only: R3F raycasts an event owner's whole subtree, and
            raycasting 40 skinned bots on every pointer move froze the town (user 2026-12-15 "seems to freeze"). */}
        <mesh geometry={HIT_GEO} material={HIT_MAT} position={[0, 1.4, 0]} dispose={null}
          onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'unit', id: mission.id }); }}
          onPointerOut={() => onHover(null)}
          onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(mission.id); }} />
        <ContactShadow radius={0.9} />
        {selected && <mesh geometry={SEL_GEO} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.09, 0]} dispose={null}>
          <meshBasicMaterial color="#ffffff" transparent opacity={0.95} depthWrite={false} />
        </mesh>}
        {mission.status === 'working' && <mesh ref={mark} geometry={MARK_GEO} material={markMat(tint)} position={[0, 3.3, 0]} dispose={null} />}
        <mesh ref={crate} geometry={CRATE_GEO} material={CRATE_MAT} position={[0, 1.75, 0.55]} visible={false} castShadow dispose={null} />
        <Suspense fallback={null}><RudyGlbAgent clip={clip} tint={tint} scale={BOT_SCALE} walkPace={WALK_PACE} /></Suspense>
      </group></group>
    </group>
  );
}, (a, b) => a.mission.id === b.mission.id && a.mission.status === b.mission.status && a.mission.department === b.mission.department
  && a.selected === b.selected && a.reduced === b.reduced && a.graph === b.graph && a.lotBy === b.lotBy
  && a.onHover === b.onHover && a.onPick === b.onPick); // the feed polls every 1.5 s with fresh objects; skip no-op re-renders

// ---------------------------------------------------------------- the town
export function RudyTown({ missions, selectedId, onSelect, setHover, picked, onPick, reduced, onGuardian }: {
  missions: RudyMission[]; selectedId: string | null; onSelect: (id: string) => void;
  setHover: (h: Hover) => void; picked: BuildingId | null; onPick: (id: BuildingId | null) => void; reduced: boolean;
  /** Clicking the Cloud Guardian flies the camera up to it. */
  onGuardian?: () => void;
}) {
  const lotList = useMemo(() => lots(), []);
  const lotBy = useMemo(() => new Map(lotList.map((l) => [l.id, l])), [lotList]);
  const graph = useMemo(() => buildGraph(lotList), [lotList]);
  const [hovered, setHovered] = useState<BuildingId | null>(null);
  const counts = useMemo(() => {
    const c = new Map<BuildingId, number>();
    for (const m of missions) { const b = itinerary(m)[0].at; c.set(b, (c.get(b) ?? 0) + 1); }
    return c;
  }, [missions]);
  return (
    <group>
      <Ground lotList={lotList} />
      <Dressing lotList={lotList} />
      <Gate />
      <RudyCloudGuardian reduced={reduced} onPick={onGuardian} />
      {lotList.map((l) => (
        <Building key={l.id} lot={l} hovered={hovered === l.id} picked={picked === l.id} count={counts.get(l.id) ?? 0} reduced={reduced}
          onHover={(id) => { setHovered(id); setHover(null); }} onPick={onPick} />
      ))}
      {missions.map((m) => (
        <TownBot key={m.id} mission={m} graph={graph} lotBy={lotBy} selected={m.id === selectedId} reduced={reduced}
          onHover={setHover} onPick={onSelect} />
      ))}
    </group>
  );
}
