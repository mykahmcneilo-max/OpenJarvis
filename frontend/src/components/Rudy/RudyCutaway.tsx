import { Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { RudyMission } from '../../lib/rudy-feed';
import {
  BAY_W, buildCutaway, FLOOR_H, liftPath, ROOM_DEPTH, SHAFT_W, type CutawayUnit, type Room,
} from './cutaway-layout';
import {
  AgentBody, animateAgent, Controls, CYAN, GOLD, Label, Mat, SkyFx, useAgentRig, type Focus, type Hover, type Sky,
} from './rudy-3d-kit';
import { RudyGlbAgent, type AgentClip } from './RudyGlbAgent';
import { RudyProp } from './RudyProp';
import { statusColor } from './world-layout';

const clipFor: Record<CutawayUnit['pose'], AgentClip> = {
  work: 'work', idle: 'wait', review: 'idle', alarm: 'alarm', rest: 'done', queue: 'idle',
};

function Marker({ color, selected, glyph }: { color: string; selected: boolean; glyph: React.RefObject<THREE.Mesh | null> }) {
  return <>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
      <ringGeometry args={[0.38, selected ? 0.62 : 0.5, 28]} />
      <meshBasicMaterial color={selected ? '#ffffff' : color} transparent opacity={0.9} />
    </mesh>
    <mesh ref={glyph} position={[0, 2.25, 0]}><octahedronGeometry args={[0.13, 0]} /><Mat color={color} intensity={2.2} /></mesh>
  </>;
}

// The RUDY command spire in cross-section (D-033). Rooms are departments; agents walk, ride the lift
// and work at consoles according to their mission's status.

const wallTint: Record<Room['kind'], string> = {
  command: '#16314f', camp: '#1b3328', barracks: '#2a2f3d', workshop: '#2c2a24',
  depot: '#1c2a33', tower: '#26213a', vault: '#2f2a1c',
};
const lampTint: Record<Room['kind'], string> = {
  command: '#9fe6ff', camp: '#b8ffcf', barracks: '#ffe2b0', workshop: '#ffd59a',
  depot: '#a8f0ff', tower: '#d3c2ff', vault: '#ffe7a3',
};

function Props({ room, width }: { room: Room; width: number }) {
  const desks = room.bays * 2;
  const back = -ROOM_DEPTH / 2;
  return <>
    {Array.from({ length: desks }, (_, d) => {
      const x = -width / 2 + (d + 0.5) * (width / desks);
      return (
        <group key={d} position={[x, 0, back + 0.55]}>
          <mesh position={[0, 0.42, 0]}><boxGeometry args={[0.95, 0.08, 0.5]} /><Mat color="#2b3a52" metal={0.4} /></mesh>
          <mesh position={[0, 0.2, 0]}><boxGeometry args={[0.08, 0.4, 0.08]} /><Mat color="#1b2433" /></mesh>
          <Suspense fallback={<mesh position={[0, 0.82, -0.18]}><boxGeometry args={[0.62, 0.36, 0.04]} /><Mat color="#0d2236" emissive={CYAN} intensity={room.open ? 0.9 : 0.15} /></mesh>}>
            <RudyProp kind="screen" position={[0.31, 0.46, -0.2]} scale={1.6} glow={room.open ? CYAN : undefined} />
          </Suspense>
        </group>
      );
    })}
    {room.kind !== 'command' && <Suspense fallback={null}>
      <RudyProp kind="crate" position={[-width / 2 + 0.45, 0, ROOM_DEPTH / 2 - 0.55]} rotation={0.3} scale={3.8} />
      <RudyProp kind="pickupCrate" position={[-width / 2 + 1.05, 0.24, ROOM_DEPTH / 2 - 0.5]} rotation={-0.2} scale={0.55} />
    </Suspense>}
    {room.kind === 'command' && <>
      <mesh position={[0, 2.1, back + 0.07]}><planeGeometry args={[width * 0.55, 1.3]} /><Mat color="#0c2a44" emissive={CYAN} intensity={0.7} /></mesh>
      <mesh position={[0, 2.1, back + 0.08]}><ringGeometry args={[0.35, 0.42, 6]} /><meshBasicMaterial color={GOLD} /></mesh>
    </>}
    {room.kind === 'camp' && <group position={[0, 0, 0.35]}>
      <mesh position={[0, 0.3, 0]}><cylinderGeometry args={[0.55, 0.6, 0.6, 18]} /><Mat color="#24364a" /></mesh>
      <mesh position={[0, 0.62, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.5, 24]} /><Mat color="#103a2a" emissive="#4be08a" intensity={1.1} /></mesh>
      <mesh position={[0, 1.15, 0]}><icosahedronGeometry args={[0.3, 0]} /><meshBasicMaterial color="#4be08a" wireframe /></mesh>
    </group>}
    {room.kind === 'barracks' && [-1, 1].map((s) => (
      <group key={s} position={[s * (width / 2 - 0.6), 0, back + 0.6]}>
        {[0.35, 1.25].map((y) => <mesh key={y} position={[0, y, 0]}><boxGeometry args={[0.8, 0.18, 1.1]} /><Mat color="#3b4a63" /></mesh>)}
      </group>
    ))}
    {room.kind === 'workshop' && <group position={[width / 2 - 0.7, 0, 0.2]}>
      <mesh position={[0, 0.25, 0]}><cylinderGeometry args={[0.3, 0.35, 0.5, 12]} /><Mat color="#4a4f5a" metal={0.6} /></mesh>
      <mesh position={[-0.2, 0.9, 0]} rotation={[0, 0, 0.6]}><boxGeometry args={[0.14, 1, 0.14]} /><Mat color="#ffb347" intensity={0.25} metal={0.5} /></mesh>
    </group>}
    {room.kind === 'depot' && [-1, 1].map((s) => (
      <group key={s} position={[s * (width / 2 - 0.45), 0, back + 0.45]}>
        <mesh position={[0, 1.1, 0]}><boxGeometry args={[0.6, 2.2, 0.6]} /><Mat color="#1d2633" metal={0.5} /></mesh>
        {[0.5, 0.9, 1.3, 1.7].map((y) => <mesh key={y} position={[0, y, 0.31]}><boxGeometry args={[0.4, 0.04, 0.02]} /><Mat color="#4be08a" intensity={2} /></mesh>)}
      </group>
    ))}
    {room.kind === 'tower' && <mesh position={[width / 2 - 0.9, 2.2, back + 0.1]}><circleGeometry args={[0.55, 24]} /><Mat color="#2a2342" emissive="#b48cff" intensity={0.6} /></mesh>}
    {room.kind === 'vault' && <mesh position={[0, 1.45, back + 0.08]}><cylinderGeometry args={[0.75, 0.75, 0.12, 28]} /><Mat color={GOLD} intensity={0.35} metal={0.9} rough={0.25} /></mesh>}
  </>;
}

function RoomView({ room, hovered, onHover, onPick, onFly, reduced }: {
  room: Room; hovered: boolean; onHover: (h: Hover) => void; onPick: () => void; onFly: () => void; reduced: boolean;
}) {
  const width = room.x1 - room.x0;
  const cx = (room.x0 + room.x1) / 2;
  const alarm = useRef<THREE.PointLight>(null);
  const swarm = useRef<THREE.Group>(null);
  const marker = useRef<THREE.Mesh>(null);
  const lit = room.open > 0;
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (alarm.current) alarm.current.intensity = reduced ? 10 : 6 + Math.abs(Math.sin(t * 4)) * 22;
    if (swarm.current && !reduced) swarm.current.rotation.y = t * 1.8;
    if (marker.current && !reduced) {
      marker.current.rotation.y = t * 1.5;
      marker.current.position.y = FLOOR_H - 0.85 + Math.sin(t * 2.4) * 0.08;
    }
  });
  const barW = Math.min(width - 1.2, 3.2);
  return (
    <group position={[cx, room.y, 0]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'structure', id: room.id }); }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}
      onDoubleClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onFly(); }}>
      <mesh position={[0, -0.12, 0]} receiveShadow><boxGeometry args={[width, 0.24, ROOM_DEPTH]} /><Mat color="#1a2a40" /></mesh>
      <mesh position={[0, FLOOR_H / 2 - 0.12, -ROOM_DEPTH / 2]}><boxGeometry args={[width, FLOOR_H - 0.24, 0.12]} />
        <Mat color={wallTint[room.kind]} emissive={hovered ? CYAN : wallTint[room.kind]} intensity={hovered ? 0.12 : lit ? 0.06 : 0} /></mesh>
      <mesh position={[0, FLOOR_H - 0.3, 0]}><boxGeometry args={[width, 0.12, ROOM_DEPTH]} /><Mat color="#141f30" /></mesh>
      <mesh position={[0, FLOOR_H - 0.4, ROOM_DEPTH / 2 - 0.3]}><boxGeometry args={[width - 0.4, 0.05, 0.08]} />
        <Mat color={lampTint[room.kind]} intensity={lit ? 2.2 : 0.3} /></mesh>
      {[-1, 1].map((s) => <mesh key={s} position={[s * (width / 2 - 0.05), FLOOR_H / 2 - 0.2, 0]}><boxGeometry args={[0.1, FLOOR_H - 0.4, ROOM_DEPTH]} /><Mat color="#223149" /></mesh>)}
      <Props room={room} width={width} />
      <pointLight position={[0, FLOOR_H - 0.9, 0.6]} color={lampTint[room.kind]} intensity={lit ? 9 : 4} distance={width + 1.5} decay={1.6} />
      <pointLight position={[0, 1.4, ROOM_DEPTH / 2 + 1.2]} color="#e8f1ff" intensity={lit ? 5 : 2.5} distance={width + 3} decay={1.4} />
      <Suspense fallback={null}>
        <group position={[width / 2 - 0.9, 0, -ROOM_DEPTH / 2 + 1]} rotation={[0, -0.5, 0]}>
          <RudyGlbAgent officer clip={room.open ? 'work' : 'idle'} tint={GOLD} scale={0.6} />
        </group>
      </Suspense>
      <Label text={room.label} sub={`${room.open} open · ${room.officer}`} position={[-width / 2 + 1.95, FLOOR_H - 0.9, ROOM_DEPTH / 2 - 0.1]} scale={[3.6, 0.9]} />
      {room.progress !== null && <group position={[width / 2 - barW / 2 - 0.4, FLOOR_H - 0.62, ROOM_DEPTH / 2 - 0.05]}>
        <mesh><boxGeometry args={[barW, 0.12, 0.04]} /><meshBasicMaterial color="#0f2238" /></mesh>
        <mesh position={[-barW / 2 + (barW * room.progress) / 2, 0, 0.01]} scale={[Math.max(room.progress, 0.001), 1, 1]}>
          <boxGeometry args={[barW, 0.12, 0.04]} /><meshBasicMaterial color={CYAN} />
        </mesh>
      </group>}
      {room.resultReady && <mesh ref={marker} position={[width / 2 - 0.6, FLOOR_H - 0.85, 1.1]}>
        <octahedronGeometry args={[0.22, 0]} /><Mat color="#4be08a" intensity={2.4} />
      </mesh>}
      {room.blocked > 0 && <>
        <pointLight ref={alarm} position={[0, FLOOR_H - 1, 0.4]} color="#ff2a40" intensity={14} distance={width + 2} decay={1.4} />
        {[[0, FLOOR_H - 0.22, width, 0.08], [0, 0.04, width, 0.08]].map(([x, y, w, h], i) => (
          <mesh key={i} position={[x, y, ROOM_DEPTH / 2]}><boxGeometry args={[w, h, 0.05]} /><Mat color="#ff4d5e" intensity={2} /></mesh>
        ))}
        {[-1, 1].map((s) => <mesh key={s} position={[s * (width / 2 - 0.02), FLOOR_H / 2 - 0.1, ROOM_DEPTH / 2]}><boxGeometry args={[0.08, FLOOR_H - 0.3, 0.05]} /><Mat color="#ff4d5e" intensity={2} /></mesh>)}
        <group ref={swarm} position={[0, 1.4, 0]}>
          {Array.from({ length: 6 }, (_, i) => {
            const a = (i / 6) * Math.PI * 2;
            return <mesh key={i} position={[Math.cos(a) * 0.7, Math.sin(i * 1.7) * 0.25, Math.sin(a) * 0.5]}>
              <octahedronGeometry args={[0.11, 0]} /><Mat color="#3a0d14" emissive="#ff4d5e" intensity={2.2} />
            </mesh>;
          })}
        </group>
      </>}
    </group>
  );
}

function CutawayAgent({ unit, selected, onHover, onPick, reduced }: {
  unit: CutawayUnit; selected: boolean; onHover: (h: Hover) => void; onPick: () => void; reduced: boolean;
}) {
  const root = useRef<THREE.Group>(null);
  const rig = useAgentRig();
  const path = useRef<THREE.Vector3[]>([]);
  const [walking, setWalking] = useState(false);
  const [px, py, pz] = unit.pos;
  useLayoutEffect(() => {
    const g = root.current;
    if (!g) return;
    if (g.userData.placed !== true || reduced) {
      g.position.set(px, py, pz);
      g.userData.placed = true;
      path.current = [];
      return;
    }
    path.current = liftPath([g.position.x, g.position.y, g.position.z], [px, py, pz]).map((p) => new THREE.Vector3(...p));
    setWalking(true);
  }, [px, py, pz, reduced]);
  useFrame(({ clock }, dt) => {
    const g = root.current;
    if (!g) return;
    const t = clock.elapsedTime + (unit.id.charCodeAt(0) % 10);
    const next = path.current[0];
    let moving = false;
    if (next) {
      const delta = next.clone().sub(g.position);
      const dist = delta.length();
      const riding = Math.abs(delta.y) > 0.01;
      const speed = riding ? 4.2 : 2.6;
      if (dist < 0.04) path.current.shift();
      else {
        g.position.add(delta.multiplyScalar(Math.min(1, (speed * dt) / dist)));
        g.rotation.y = riding ? 0 : Math.atan2(next.x - g.position.x, next.z - g.position.z);
        moving = !riding;
      }
    } else {
      g.rotation.y += (unit.facing - g.rotation.y) * Math.min(1, dt * 4);
      if (walking) setWalking(false);
    }
    animateAgent(rig, t, moving, unit.pose, reduced);
  });
  return (
    <group ref={root}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'unit', id: unit.id }); }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}>
      <Suspense fallback={<AgentBody rig={rig} color={statusColor(unit.mission.status)} selected={selected} />}>
        <Marker color={statusColor(unit.mission.status)} selected={selected} glyph={rig.glyph} />
        <RudyGlbAgent clip={walking && !reduced ? 'walk' : clipFor[unit.pose]} tint={statusColor(unit.mission.status)} scale={0.75} />
      </Suspense>
    </group>
  );
}

function Shaft({ floors, reduced }: { floors: number; reduced: boolean }) {
  const car = useRef<THREE.Group>(null);
  const depth = floors * FLOOR_H;
  useFrame(({ clock }) => {
    if (!car.current || reduced) return;
    const u = (Math.sin(clock.elapsedTime * 0.35) + 1) / 2;
    car.current.position.y = -FLOOR_H - u * (depth - FLOOR_H) + 0.02;
  });
  return (
    <group>
      <mesh position={[0, -depth / 2, -0.2]}><boxGeometry args={[SHAFT_W - 0.2, depth, 2.4]} />
        <meshStandardMaterial color="#123049" emissive={CYAN} emissiveIntensity={0.08} transparent opacity={0.28} /></mesh>
      {[-1, 1].map((s) => <mesh key={s} position={[s * (SHAFT_W / 2 - 0.15), -depth / 2, 0.9]}><boxGeometry args={[0.06, depth, 0.06]} /><Mat color={CYAN} intensity={1.2} /></mesh>)}
      {Array.from({ length: floors }, (_, f) => (
        <mesh key={f} position={[0, -(f + 1) * FLOOR_H - 0.12, 0]}><boxGeometry args={[SHAFT_W, 0.24, ROOM_DEPTH]} /><Mat color="#17263b" /></mesh>
      ))}
      <group ref={car} position={[0, -FLOOR_H, -0.6]}>
        <mesh position={[0, 1.2, 0]}><boxGeometry args={[SHAFT_W - 0.6, 2.4, 0.9]} />
          <meshStandardMaterial color="#1b3a5c" emissive={CYAN} emissiveIntensity={0.25} transparent opacity={0.55} /></mesh>
      </group>
    </group>
  );
}

function Surface({ width }: { width: number }) {
  const beacon = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    if (beacon.current) beacon.current.emissiveIntensity = 1 + Math.abs(Math.sin(clock.elapsedTime * 2)) * 3;
  });
  return (
    <group>
      <mesh position={[0, -0.15, -0.5]}><boxGeometry args={[width, 0.3, 4]} /><Mat color="#14233a" /></mesh>
      <mesh position={[0, 0.005, 1.5]}><boxGeometry args={[width, 0.02, 0.06]} /><Mat color={CYAN} intensity={1.4} /></mesh>
      <mesh position={[0, 4.2, -0.6]}><boxGeometry args={[SHAFT_W + 1.4, 8.4, 2.2]} />
        <meshStandardMaterial color="#1f4f7c" emissive={CYAN} emissiveIntensity={0.18} transparent opacity={0.75} metalness={0.6} roughness={0.15} /></mesh>
      {[1.6, 3.2, 4.8, 6.4].map((y) => <mesh key={y} position={[0, y, 0.52]}><boxGeometry args={[SHAFT_W + 1.42, 0.06, 0.02]} /><Mat color={CYAN} intensity={1} /></mesh>)}
      <mesh position={[0, 9.6, -0.6]}><cylinderGeometry args={[0.05, 0.08, 2.4]} /><Mat color="#c8d6e8" /></mesh>
      <mesh position={[0, 10.85, -0.6]}><sphereGeometry args={[0.16, 12, 10]} />
        <meshStandardMaterial ref={beacon} color="#ff6a7a" emissive="#ff2a40" emissiveIntensity={2} /></mesh>
      <Label text="RUDY Command Spire" sub="intake lobby · surface" position={[SHAFT_W / 2 + 4.2, 2.2, 0.6]} scale={[4, 1]} />
    </group>
  );
}

function Strata({ floors, width }: { floors: number; width: number }) {
  const depth = floors * FLOOR_H + 3;
  const veins = useMemo(() => Array.from({ length: 26 }, (_, i) => {
    const r = (n: number) => ((Math.sin(i * 127.1 + n * 311.7) * 43758.5453) % 1 + 1) % 1;
    return { x: (r(1) - 0.5) * width, y: -0.8 - r(2) * (depth - 1), w: 1 + r(3) * 4, a: (r(4) - 0.5) * 0.8 };
  }), [width, depth]);
  return (
    <group>
      <mesh position={[0, -depth / 2, -1.75]}><planeGeometry args={[width, depth]} /><Mat color="#0b1626" /></mesh>
      {veins.map((v, i) => <mesh key={i} position={[v.x, v.y, -1.7]} rotation={[0, 0, v.a]}>
        <planeGeometry args={[v.w, 0.04]} /><meshBasicMaterial color={CYAN} transparent opacity={0.16} />
      </mesh>)}
    </group>
  );
}

export function CutawayScene({ missions, selectedId, onSelect, onStationSelect, hover, setHover, reduced, now, focus, onFocus, sky }: {
  missions: RudyMission[]; selectedId: string | null; onSelect: (id: string) => void; onStationSelect: (id: string) => void;
  hover: Hover; setHover: (h: Hover) => void; reduced: boolean; now: number;
  focus: Focus; onFocus: (at: [number, number, number]) => void; sky: Sky;
}) {
  const world = useMemo(() => buildCutaway(missions, now), [missions, now]);
  const span = world.rooms.reduce((m, r) => Math.max(m, Math.abs(r.x0), Math.abs(r.x1)), BAY_W * 3);
  const width = span * 2 + 8;
  const midY = -(world.floors * FLOOR_H) / 2 + 2.5;
  return (
    <>
      <color attach="background" args={[sky.bg]} />
      <fog attach="fog" args={[sky.bg, 70, 140]} />
      <hemisphereLight args={['#9fd4ff', '#0b1220', 0.2 + sky.light * 0.3]} />
      <SkyFx sky={sky} reduced={reduced} box={{ x: width / 2, y0: 0.3, y1: 24, z0: -2, z1: 5 }} />
      <directionalLight position={[10, 20, 30]} intensity={0.5} />
      <Strata floors={world.floors} width={width} />
      <Surface width={width} />
      <Shaft floors={world.floors} reduced={reduced} />
      {world.rooms.map((room) => (
        <RoomView key={room.id} room={room} reduced={reduced} hovered={hover?.kind === 'structure' && hover.id === room.id}
          onHover={setHover} onPick={() => onStationSelect(room.id)} onFly={() => onFocus([(room.x0 + room.x1) / 2, room.y + 1.6, 0])} />
      ))}
      {world.units.map((unit) => (
        <CutawayAgent key={unit.id} unit={unit} reduced={reduced} selected={unit.id === selectedId}
          onHover={setHover} onPick={() => onSelect(unit.id)} />
      ))}
      <Controls rotate={false} target={[0, midY - 0.5, 0]} minDistance={10} maxDistance={110} focus={focus} focusDistance={14} reduced={reduced} />
    </>
  );
}

export const cutawayCamera = (missions: RudyMission[], now: number) => {
  const { floors } = buildCutaway(missions, now);
  const midY = -(floors * FLOOR_H) / 2 + 2.5;
  return { position: [0, midY - 0.5, 38] as [number, number, number], fov: 34 };
};
