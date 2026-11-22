import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { useRudyFeed, type RudyMission } from '../../lib/rudy-feed';
import { layoutEmbassies } from './embassy-layout';
import { buildForces, type Force, type ForceTeam } from './forces';
import { RudyEmbassies } from './RudyEmbassies';
import { layoutHarbor } from './harbor-layout';
import { RudyHarbor } from './RudyHarbor';
import { FLOOR_ASSIGNMENT_LIMIT } from './floor-layout';
import { CutawayScene, cutawayCamera } from './RudyCutaway';
import { RudyAlertCard } from './RudyAlertCard';
import { RudyAskWidget } from './RudyAskWidget';
import { RudyForces } from './RudyForces';
import { RudyHexTerrain } from './RudyHexTerrain';
import { RudyBaseDressing } from './RudyBaseDressing';
import { RudyMarch } from './RudyMarch';
import { RudyPost } from './RudyPost';
import { GENERAL_POS, RudyGeneral, RudyGeneralOverlay } from './RudyGeneral';
import type { Say } from './RudyReplyBubbles';
import { IntroSweep, RudyBurst, RudyFoam, RudySea } from './RudyAmbience';
import { newlyDone } from './wow';
import { ContactShadow } from './RudyContactShadow';
import { labelY, terrainHeightAt, useTopY } from './grounding-react';
import { RudyProgress } from './RudyProgress';
import { RudyGlbAgent } from './RudyGlbAgent';
import { RudyIncidentScene } from './RudyIncidentScene';
import { teamColor, teamFor } from './RudyKayKit';
import { MilitaryBase } from './RudyMilitary';
import { RudyMinimap } from './RudyMinimap';
import {
  AgentBody, animateAgent, Controls, CYAN, GOLD, hasWebGL, Inspector, Label, Mat, PerfProbe, SkyFx, skyFor, useAgentRig,
  type Focus, type Hover, type PerfSample, type Sky,
} from './rudy-3d-kit';
import { buildWorld, officerFor, statusColor, type Incident, type Structure, type Unit } from './world-layout';

// RUDY Command 3D (D-031 / D-033). Two views of the same live missions: the Cutaway command spire
// (default) and the Field HQ map. Same props as RudyFloor so the page can swap them.

type Mode = 'cutaway' | 'field';
const MODE_KEY = 'rudy.command.view';

function Building({ s }: { s: Structure }) {
  switch (s.kind) {
    case 'command':
      return <group>
        <mesh position={[0, 0.5, 0]} castShadow receiveShadow><boxGeometry args={[5, 1, 5]} /><Mat color="#1b2a44" /></mesh>
        <mesh position={[0, 4.5, 0]} castShadow><boxGeometry args={[2.4, 7, 2.4]} /><Mat color="#2a5a8c" emissive={CYAN} intensity={0.25} opacity={0.82} metal={0.6} rough={0.15} /></mesh>
        <mesh position={[0, 8.3, 0]}><boxGeometry args={[2.8, 0.25, 2.8]} /><Mat color={CYAN} intensity={1.4} /></mesh>
        <mesh position={[0, 9.6, 0]}><cylinderGeometry args={[0.05, 0.05, 2.4]} /><Mat color="#c8d6e8" /></mesh>
        <mesh position={[0.45, 10.4, 0]}><boxGeometry args={[0.9, 0.5, 0.04]} /><Mat color={CYAN} intensity={1.2} /></mesh>
      </group>;
    case 'camp':
      return <group>
        {[[-1.3, 0.6], [1.3, 0.6], [0, -1.2]].map(([x, z], i) => (
          <mesh key={i} position={[x, 0.85, z]} rotation={[0, Math.PI / 4, 0]} castShadow>
            <coneGeometry args={[1.1, 1.7, 4]} /><Mat color={i === 2 ? '#4f6b45' : '#5c7a50'} />
          </mesh>
        ))}
        <mesh position={[0, 0.2, 0.4]}><icosahedronGeometry args={[0.28, 0]} /><Mat color="#ff9a3c" intensity={2.2} /></mesh>
        <pointLight position={[0, 0.8, 0.4]} color="#ff9a3c" intensity={6} distance={5} />
      </group>;
    case 'barracks':
      return <group>
        <mesh position={[0, 0.8, 0]} castShadow receiveShadow><boxGeometry args={[4.6, 1.6, 2.2]} /><Mat color="#3b4a5e" /></mesh>
        <mesh position={[0, 1.95, 0]} rotation={[0, 0, Math.PI / 2]} scale={[0.75, 1, 1.6]} castShadow>
          <cylinderGeometry args={[1, 1, 4.8, 3]} /><Mat color="#27364a" />
        </mesh>
        {[-1.5, 0, 1.5].map((x) => <mesh key={x} position={[x, 0.9, 1.11]}><boxGeometry args={[0.6, 0.4, 0.02]} /><Mat color="#ffd27a" intensity={1.5} /></mesh>)}
      </group>;
    case 'workshop':
      return <group>
        <mesh position={[0, 1.1, 0]} castShadow receiveShadow><boxGeometry args={[3.6, 2.2, 3]} /><Mat color="#46505e" metal={0.4} /></mesh>
        {[-1, 0, 1].map((x) => <mesh key={x} position={[x, 2.45, 0]} rotation={[0, 0, 0.5]}><boxGeometry args={[1.1, 0.12, 3]} /><Mat color="#5b6878" /></mesh>)}
        <mesh position={[1.3, 3, -0.9]}><cylinderGeometry args={[0.22, 0.28, 2.2]} /><Mat color="#2a2f38" /></mesh>
        <mesh position={[0, 0.8, 1.51]}><boxGeometry args={[1.4, 1.2, 0.02]} /><Mat color={CYAN} intensity={0.9} /></mesh>
      </group>;
    case 'depot':
      return <group>
        {[-0.9, 0.9].map((x) => <mesh key={x} position={[x, 1, 0]} castShadow><cylinderGeometry args={[0.8, 0.8, 2, 14]} /><Mat color="#6d7a8c" metal={0.7} rough={0.3} /></mesh>)}
        <mesh position={[0, 0.3, 1.4]}><boxGeometry args={[3, 0.6, 1]} /><Mat color="#334155" /></mesh>
        <mesh position={[0, 2.05, 0]}><boxGeometry args={[3.2, 0.08, 0.3]} /><Mat color="#4be08a" intensity={1.2} /></mesh>
      </group>;
    case 'tower':
      return <group>
        {[[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]].map(([x, z], i) => (
          <mesh key={i} position={[x * 0.8, 2, z * 0.8]}><boxGeometry args={[0.16, 4, 0.16]} /><Mat color="#596476" /></mesh>
        ))}
        <mesh position={[0, 4.3, 0]} castShadow><boxGeometry args={[1.8, 1, 1.8]} /><Mat color="#2b3b52" emissive={CYAN} intensity={0.3} /></mesh>
        <mesh position={[0, 5, 0]}><coneGeometry args={[1.4, 0.7, 4]} /><Mat color="#1d2738" /></mesh>
        <spotLight position={[0, 4.4, 0]} angle={0.35} intensity={30} distance={14} color="#bfefff" />
      </group>;
    case 'vault':
      return <group>
        <mesh position={[0, 0.8, 0]} castShadow><boxGeometry args={[3, 1.6, 3]} /><Mat color="#3a3a46" metal={0.5} /></mesh>
        <mesh position={[0, 1.65, 0]}><boxGeometry args={[3.1, 0.1, 3.1]} /><Mat color={GOLD} intensity={1} metal={0.8} /></mesh>
        <mesh position={[0, 0.8, 1.51]}><cylinderGeometry args={[0.5, 0.5, 0.05, 20]} /><Mat color={GOLD} intensity={0.6} metal={0.9} /></mesh>
      </group>;
  }
}

function StructureView({ s, hovered, onHover, onPick, onFly }: {
  s: Structure; hovered: boolean; onHover: (h: Hover) => void; onPick: () => void; onFly: () => void;
}) {
  const body = useRef<THREE.Group>(null);
  const top = useTopY(body, s.kind === 'command' ? 7.5 : 5);
  return (
    <group position={[s.pos[0], terrainHeightAt(s.pos[0], s.pos[1]), s.pos[1]]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'structure', id: s.id }); }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}
      onDoubleClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onFly(); }}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
        <ringGeometry args={[s.kind === 'command' ? 3.9 : 2.7, s.kind === 'command' ? 4.1 : 2.9, 6]} />
        <meshBasicMaterial color={teamColor[teamFor(s.officer)]} transparent opacity={hovered ? 0.95 : 0.4} />
      </mesh>
      <group ref={body}><Suspense fallback={<Building s={s} />}>
        <MilitaryBase kind={s.kind} team={teamFor(s.officer)} />
      </Suspense></group>
      {(hovered || s.kind === 'command') && <Label text={s.label} sub={s.active ? `${s.active} active · ${s.officer}` : s.officer} position={[0, labelY(top), 0]} />}
    </group>
  );
}

const SCRATCH = new THREE.Vector3(); // reused every frame instead of a clone per unit per frame

function UnitView({ unit, officer, selected, onHover, onPick, reduced }: {
  unit: Unit; officer?: boolean; selected: boolean; onHover: (h: Hover) => void; onPick: () => void; reduced: boolean;
}) {
  const root = useRef<THREE.Group>(null);
  const rig = useAgentRig();
  const [walking, setWalking] = useState(false);
  const [tx, tz] = unit.pos;
  const target = useMemo(() => new THREE.Vector3(tx, terrainHeightAt(tx, tz), tz), [tx, tz]);
  // Place once on mount; later status changes walk the unit to its new spot instead of jumping.
  useLayoutEffect(() => {
    const g = root.current;
    if (g && (g.userData.placed !== true || reduced)) {
      g.position.copy(target);
      g.userData.placed = true;
    }
  }, [target, reduced]);
  const color = officer ? GOLD : statusColor(unit.mission.status);
  const pose = unit.mission.status === 'working' ? 'work' : unit.mission.status === 'blocked' ? 'alarm' : 'idle';
  useFrame(({ clock }, dt) => {
    const g = root.current;
    if (!g) return;
    const t = clock.elapsedTime + (unit.id.charCodeAt(0) % 10);
    const delta = SCRATCH.copy(target).sub(g.position);
    const dist = delta.length();
    const moving = dist > 0.05 && !reduced;
    if (moving !== walking) setWalking(moving);
    if (moving) {
      g.position.add(delta.multiplyScalar(Math.min(1, (3.2 * dt) / dist)));
      g.rotation.y = Math.atan2(target.x - g.position.x, target.z - g.position.z);
    } else g.rotation.y += (unit.facing - g.rotation.y) * Math.min(1, dt * 4);
    animateAgent(rig, t, moving, officer ? 'review' : pose, reduced);
  });
  return (
    <group ref={root}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'unit', id: unit.id }); }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}>
      <ContactShadow radius={officer ? 0.7 : 0.6} />
      <Suspense fallback={<AgentBody rig={rig} color={color} officer={officer} selected={selected} />}>
        <RudyGlbAgent clip={walking ? 'walk' : officer ? 'idle' : pose === 'work' ? 'work' : pose === 'alarm' ? 'alarm' : 'wait'}
          tint={teamColor[teamFor(officerFor(unit.station))]} scale={officer ? 0.8 : 0.72} officer={officer} />
      </Suspense>
    </group>
  );
}

function IncidentView({ inc, onHover, onPick, reduced }: {
  inc: Incident; onHover: (h: Hover) => void; onPick: () => void; reduced: boolean;
}) {
  const beacon = useRef<THREE.MeshStandardMaterial>(null);
  const drone = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (beacon.current) beacon.current.emissiveIntensity = reduced ? 1.5 : 1 + Math.abs(Math.sin(t * 3)) * 2.2;
    if (drone.current && !reduced) {
      drone.current.position.set(Math.cos(t * 1.4) * 0.9, 2.6 + Math.sin(t * 3) * 0.15, Math.sin(t * 1.4) * 0.9);
      drone.current.rotation.y = t * 4;
    }
  });
  return (
    <group position={[inc.pos[0], terrainHeightAt(inc.pos[0], inc.pos[1]), inc.pos[1]]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'incident', id: inc.id }); }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
        <ringGeometry args={[0.9, 1.15, 32]} /><meshBasicMaterial color="#ff4d5e" transparent opacity={0.8} />
      </mesh>
      <mesh position={[0, 1.6, 0]}>
        <cylinderGeometry args={[0.12, 0.3, 3.2, 10, 1, true]} />
        <meshStandardMaterial ref={beacon} color="#ff4d5e" emissive="#ff2238" emissiveIntensity={2} transparent opacity={0.55} side={THREE.DoubleSide} />
      </mesh>
      <group ref={drone} position={[0.9, 2.6, 0]}>
        <mesh><octahedronGeometry args={[0.28, 0]} /><Mat color="#3a0d14" emissive="#ff4d5e" intensity={1.4} /></mesh>
        <mesh rotation={[0, 0, Math.PI / 2]}><boxGeometry args={[0.04, 0.9, 0.04]} /><Mat color="#ff4d5e" intensity={1} /></mesh>
      </group>
      <pointLight position={[0, 1.4, 0]} color="#ff3045" intensity={8} distance={6} />
    </group>
  );
}

function Roads({ structures }: { structures: Structure[] }) {
  return <>{structures.filter((s) => s.id !== 'hq').map((s) => {
    const len = Math.hypot(s.pos[0], s.pos[1]);
    return (
      <mesh key={s.id} position={[s.pos[0] / 2, 0.015, s.pos[1] / 2]}
        rotation={[-Math.PI / 2, 0, -Math.atan2(s.pos[1], s.pos[0])]}>
        <planeGeometry args={[len, 0.5]} />
        <meshStandardMaterial color="#132a44" emissive={CYAN} emissiveIntensity={0.08} />
      </mesh>
    );
  })}</>;
}

const DISTRICT_RADIUS = 31;

/** Pure: HQ at the centre; each division (by commanding officer's team) gets its own sector, its stations in a ring round the district centre. */
export function districtLayout(structures: Structure[]): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();
  const teams = new Map<string, Structure[]>();
  for (const st of structures) {
    if (st.kind === 'command') { out.set(st.id, [0, 0]); continue; }
    const t = teamFor(st.officer); teams.set(t, [...(teams.get(t) ?? []), st]);
  }
  const order = ['blue', 'red', 'green', 'yellow'].filter((t) => teams.has(t));
  order.forEach((t, k) => {
    const a = -Math.PI / 2 + (k / order.length) * Math.PI * 2 + Math.PI / order.length;
    const cx = Math.cos(a) * DISTRICT_RADIUS; const cz = Math.sin(a) * DISTRICT_RADIUS;
    const list = teams.get(t)!; const r = list.length === 1 ? 0 : Math.max(7, list.length * 2.1);
    list.forEach((st, i) => {
      const b = a + Math.PI + (i / list.length) * Math.PI * 2;
      out.set(st.id, [cx + Math.cos(b) * r, cz + Math.sin(b) * r]);
    });
  });
  return out;
}
const DIVISION_NAME: Record<string, string> = { blue: 'HQ & Intelligence Division', red: 'Reliability Division', green: 'Build Division', yellow: 'Company Branch' };

/** Divisions as districts: a coloured district ground under each division's stations and a banner readable from far out. */
function Districts({ structures }: { structures: Structure[] }) {
  const districts = useMemo(() => {
    const groups = new Map<string, Structure[]>();
    for (const st of structures) { if (st.kind === 'command') continue; const t = teamFor(st.officer); groups.set(t, [...(groups.get(t) ?? []), st]); }
    return [...groups.entries()].map(([team, list]) => {
      const cx = list.reduce((a, st) => a + st.pos[0], 0) / list.length;
      const cz = list.reduce((a, st) => a + st.pos[1], 0) / list.length;
      const r = Math.max(...list.map((st) => Math.hypot(st.pos[0] - cx, st.pos[1] - cz))) + 7;
      return { team: team as keyof typeof teamColor, cx, cz, r, officer: list[0].officer, n: list.length };
    });
  }, [structures]);
  return <>{districts.map((d) => (
    <group key={d.team} position={[d.cx, 0, d.cz]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}><circleGeometry args={[d.r, 6]} /><meshBasicMaterial color={teamColor[d.team]} transparent opacity={0.14} depthWrite={false} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}><ringGeometry args={[d.r - 0.35, d.r, 6]} /><meshBasicMaterial color={teamColor[d.team]} transparent opacity={0.55} depthWrite={false} /></mesh>
      <Label text={DIVISION_NAME[d.team] ?? d.team} sub={`${d.officer} · ${d.n} stations`} position={[0, 11, 0]} scale={[7, 1.75]} />
    </group>
  ))}</>;
}

function FieldScene({ missions, selectedId, onSelect, onStationSelect, hover, setHover, reduced, focus, onFocus, sky, forces, now, general }: {
  missions: RudyMission[]; selectedId: string | null; onSelect: (id: string) => void; forces: Force[]; now: number;
  onStationSelect: (id: string) => void; hover: Hover; setHover: (h: Hover) => void; reduced: boolean;
  focus: Focus; onFocus: (at: [number, number, number]) => void; sky: Sky;
  general: { overlay: RefObject<HTMLDivElement | null>; onOpen: () => void };
}) {
  const world = useMemo(() => {
    const base = buildWorld(missions);
    // Districts (user: "divisions look like actual districting"): each division's stations cluster in
    // their own sector around HQ; soldiers move with their station.
    const placed = districtLayout(base.structures);
    const shift = new Map(base.structures.map((st) => { const p = placed.get(st.id) ?? st.pos; return [st.id, [p[0] - st.pos[0], p[1] - st.pos[1]] as [number, number]]; }));
    const w = {
      structures: base.structures.map((st) => ({ ...st, pos: placed.get(st.id) ?? st.pos })),
      units: base.units.map((u) => { const d = shift.get(u.station) ?? [0, 0]; return { ...u, pos: [u.pos[0] + d[0], u.pos[1] + d[1]] as [number, number] }; }),
      incidents: base.incidents.map((i) => { const d = shift.get(i.station) ?? [0, 0]; return { ...i, pos: [i.pos[0] + d[0], i.pos[1] + d[1]] as [number, number] }; }),
    };
    // KayKit buildings fill a whole hex, so troops muster further out from their station than the old markers.
    const at = new Map(w.structures.map((s) => [s.id, s.pos]));
    const spread = (u: Unit): Unit => {
      const [sx, sz] = at.get(u.station) ?? [0, 0];
      const k = u.station === 'hq' ? 2.1 : 1.8;
      return { ...u, pos: [sx + (u.pos[0] - sx) * k, sz + (u.pos[1] - sz) * k] };
    };
    const units = w.units.map(spread);
    const moved = new Map(units.map((u) => [u.id, u.pos]));
    return { ...w, units, incidents: w.incidents.map((i) => {
      const p = moved.get(i.missionId);
      return p ? { ...i, pos: [p[0] - 0.9, p[1] - 0.9] as [number, number] } : i;
    }) };
  }, [missions]);
  // Celebrate missions that just finished: a spark fountain at the worker's spot (never on first load).
  const seen = useRef<Map<string, string>>(new Map());
  const [bursts, setBursts] = useState<{ id: string; at: [number, number, number] }[]>([]);
  useEffect(() => {
    const done = newlyDone(seen.current, world.units.map((u) => ({ id: u.id, status: u.mission.status })));
    seen.current = new Map(world.units.map((u) => [u.id, u.mission.status]));
    if (!done.length || reduced) return;
    const at = new Map(world.units.map((u) => [u.id, u.pos]));
    setBursts((b) => [...b, ...done.slice(0, 6).map((id) => ({ id: `${id}-${Date.now()}`, at: [at.get(id)![0], 0, at.get(id)![1]] as [number, number, number] }))]);
  }, [world.units, reduced]);
  const dropBurst = useCallback((id: string) => setBursts((b) => b.filter((x) => x.id !== id)), []);
  // Allied embassies (every model/tool) on the island edge; terrain stays clear under them.
  const allies = useMemo(() => layoutEmbassies(forces, missions, world.structures), [forces, missions, world.structures]);
  const ships = useMemo(() => layoutHarbor(missions, now), [missions, now]);
  const terrainClear = useMemo(() => [...world.structures,
    ...allies.embassies.map((e) => ({ id: `ally-${e.id}`, label: e.label, kind: 'camp' as const, pos: e.pos, officer: '', active: 0 })),
    { id: 'general', label: 'General', kind: 'camp' as const, pos: GENERAL_POS, officer: '', active: 0 },
    { id: 'harbor', label: 'Harbor', kind: 'camp' as const, pos: [41, 0] as [number, number], officer: '', active: 0 }],
  [world.structures, allies.embassies]);
  return (
    <>
      <color attach="background" args={['#a9cfe6']} />
      <fog attach="fog" args={['#a9cfe6', 80, 230]} />
      <RudySea reduced={reduced} />
      <RudyFoam reduced={reduced} />
      <hemisphereLight args={['#e4f3ff', '#4a3a28', 0.7 + sky.light * 0.5]} />
      <SkyFx sky={sky} reduced={reduced} box={{ x: 32, y0: 0, y1: 26, z0: -32, z1: 32 }} />
      <directionalLight position={[-20, 32, 14]} intensity={1.2 + sky.light * 1.2} color="#ffe3bd" castShadow shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004} shadow-camera-left={-64} shadow-camera-right={64} shadow-camera-top={64} shadow-camera-bottom={-64} />
      <directionalLight position={[26, 14, -18]} intensity={0.35 + sky.light * 0.25} color="#a9c8ff" />
      <Suspense fallback={<mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><circleGeometry args={[30, 6]} /><meshStandardMaterial color="#6f9a4c" /></mesh>}>
        <RudyHexTerrain structures={terrainClear} />
      </Suspense>
      <Suspense fallback={null}>
        <RudyBaseDressing structures={world.structures} />
      </Suspense>
      <Districts structures={world.structures} />
      <RudyMarch structures={world.structures} reduced={reduced} />
      <RudyEmbassies embassies={allies.embassies} lines={allies.lines} reduced={reduced} onHover={() => undefined} />
      <RudyHarbor ships={ships} reduced={reduced} onHover={setHover} onPick={onSelect} />
      <RudyPost />
      <RudyGeneral overlay={general.overlay} onOpen={general.onOpen} reduced={reduced} />
      {world.structures.map((s) => (
        <StructureView key={s.id} s={s} hovered={hover?.kind === 'structure' && hover.id === s.id}
          onHover={setHover} onPick={() => onStationSelect(s.id)} onFly={() => onFocus([s.pos[0], 0, s.pos[1]])} />
      ))}
      {world.structures.map((s) => {
        const a = Math.atan2(-s.pos[1], -s.pos[0]) || -Math.PI / 2;
        const r = s.kind === 'command' ? 5.6 : 4.1;
        const pos: [number, number] = [s.pos[0] + Math.cos(a + 0.7) * r, s.pos[1] + Math.sin(a + 0.7) * r];
        const officer: Unit = {
          id: `officer-${s.id}`, station: s.id, pos, facing: Math.atan2(-pos[0], -pos[1]),
          mission: { id: `officer-${s.id}`, playbook: `${s.label} command`, status: 'reviewing', step: 0, total_steps: 0, department: s.id, worker: s.officer },
        };
        return <UnitView key={officer.id} unit={officer} officer selected={false} reduced={reduced}
          onHover={(h) => setHover(h && { kind: 'structure', id: s.id })} onPick={() => onStationSelect(s.id)} />;
      })}
      {world.units.map((u) => (
        <UnitView key={u.id} unit={u} selected={u.id === selectedId} reduced={reduced}
          onHover={setHover} onPick={() => onSelect(u.id)} />
      ))}
      {/* One incident scene per station: several blocked missions at one base share the scene (and its light). */}
      {world.incidents.filter((inc, i, all) => all.findIndex((o) => o.station === inc.station) === i).map((inc) => (
        <RudyIncidentScene key={inc.id} inc={inc} reduced={reduced} onHover={setHover} onPick={() => onSelect(inc.missionId)} />
      ))}
      {bursts.map((b) => <RudyBurst key={b.id} at={b.at} reduced={reduced} onDone={() => dropBurst(b.id)} />)}
      <IntroSweep home={[0, 44, 50]} reduced={reduced} />
      <Controls focus={focus} focusDistance={14} minDistance={4} maxDistance={160} reduced={reduced} />
    </>
  );
}

function readMode(): Mode {
  try {
    return window.localStorage.getItem(MODE_KEY) === 'cutaway' ? 'cutaway' : 'field';
  } catch {
    return 'field';
  }
}

const toggle = 'pointer-events-auto rounded-md px-2.5 py-1 font-mono text-[11px] tracking-widest transition-colors';

export function RudyWorld3D({ missions, selectedId, onSelect, onStationSelect, onUnavailable, immersive = false, detail, onCloseDetail }: {
  /** Full details for the selected bot, shown as a glass sheet inside the world (immersive mode). */
  detail?: ReactNode; onCloseDetail?: () => void;
  /** Command home screen: the world fills the window, no app sidebar; everything else lives in the glass menu. */
  immersive?: boolean;
  missions: RudyMission[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onStationSelect: (id: string) => void;
  onUnavailable: () => void;
}) {
  const [hover, setHover] = useState<Hover>(null);
  const [mode, setMode] = useState<Mode>(readMode);
  const [focus, setFocus] = useState<Focus>(null);
  const [perf, setPerf] = useState<PerfSample | null>(null);
  const [forces, setForces] = useState(false);
  const [progress, setProgress] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [openSignal, setOpenSignal] = useState(0);
  const [say, setSay] = useState<Say>({ lines: [], typing: false });
  const generalOverlay = useRef<HTMLDivElement>(null);
  const openChat = () => setOpenSignal((n) => n + 1);
  const report = useRudyFeed<{ teams: ForceTeam[] }>('report', 15000);
  const allied = useMemo(() => buildForces(report.data?.teams ?? []), [report.data]);
  // Keyboard focus shows the same glass inspector as hover (prompt v3: hover or keyboard focus).
  const [keyInspect, setKeyInspect] = useState(false);
  // The keyboard inspector is a pop-up, not a fixture: it closes after 6 s or as soon as the pointer moves on the map.
  useEffect(() => {
    if (!keyInspect) return;
    const t = window.setTimeout(() => setKeyInspect(false), 6000);
    return () => window.clearTimeout(t);
  }, [keyInspect, selectedId]);
  const [full, setFull] = useState(immersive);
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const supported = useMemo(hasWebGL, []);
  const now = useMemo(() => Date.now() / 1000, [missions]);
  useEffect(() => { if (!supported) onUnavailable(); }, [supported, onUnavailable]);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const selected = missions.find((m) => m.id === selectedId);
  const shown = missions.slice(0, FLOOR_ASSIGNMENT_LIMIT);
  const sky = useMemo(() => {
    const open = missions.slice(0, FLOOR_ASSIGNMENT_LIMIT).filter((m) => m.status !== 'done' && m.status !== 'cancelled');
    return skyFor(new Date().getHours(), open.filter((m) => m.status === 'blocked').length, open.length);
  }, [missions]);
  const fly = (at: [number, number, number]) => setFocus((f) => ({ at, n: (f?.n ?? 0) + 1 }));

  function choose(next: Mode) {
    setMode(next);
    setHover(null);
    setFocus(null);
    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      /* per-viewer convenience only */
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // One Esc dismisses the keyboard inspector and leaves full window together.
    if (event.key === 'Escape' && (progress || keyInspect || menuOpen || (full && !immersive))) {
      event.preventDefault(); setKeyInspect(false); setMenuOpen(false); setProgress(false); if (!immersive) setFull(false); return;
    }
    if (!missions.length || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
    event.preventDefault();
    const i = missions.findIndex((m) => m.id === selectedId);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    onSelect(missions[(i + step + missions.length) % missions.length].id);
    setKeyInspect(true);
  }

  if (!supported) return null;
  const cutCam = cutawayCamera(missions, now);
  const view = (
    <div className={`${full ? 'fixed inset-0 z-[9999] h-screen' : 'relative h-[min(72vh,52rem)] min-h-[30rem] rounded-lg'} w-full overflow-hidden bg-[#050b14] outline-none focus-visible:ring-2 focus-visible:ring-[#38e1ff]`}
      tabIndex={0} role="application" onKeyDown={onKeyDown} onPointerMove={() => keyInspect && setKeyInspect(false)}
      aria-label={`RUDY Command, ${mode === 'cutaway' ? 'cutaway spire' : 'field map'} 3D view. Use the left and right arrow keys to step through workers; the worker list button shows every worker as text.`}>
      <Canvas key={mode} shadows={mode === 'field' ? 'soft' : false} dpr={[1, 1.5]} frameloop={visible ? 'always' : 'never'}
        camera={mode === 'cutaway'
          ? { position: cutCam.position, fov: cutCam.fov, near: 0.5, far: 300 }
          : { position: [0, 44, 50], fov: 40, near: 0.3, far: 420 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; }}
        onPointerMissed={() => setHover(null)}>
        {mode === 'cutaway'
          ? <CutawayScene missions={missions} selectedId={selectedId} onSelect={onSelect} onStationSelect={onStationSelect}
              hover={hover} setHover={setHover} reduced={reduced} now={now} focus={focus} onFocus={fly} sky={sky} />
          : <FieldScene missions={missions} selectedId={selectedId} onSelect={onSelect} onStationSelect={onStationSelect}
              hover={hover} setHover={setHover} reduced={reduced} focus={focus} onFocus={fly} sky={sky} forces={allied} now={now}
              general={{ overlay: generalOverlay, onOpen: openChat }} />}
        <PerfProbe onSample={setPerf} />
      </Canvas>
      <Inspector hover={hover} selected={hover || keyInspect ? selected : undefined} missions={missions} />
      <RudyAlertCard missions={missions} selectedId={selectedId} onOpen={onSelect} reduced={reduced} />
      {mode === 'field' && <RudyGeneralOverlay overlay={generalOverlay} say={say} onOpen={openChat} />}
      <RudyAskWidget missions={missions} onOpen={onSelect} onOpenChange={setAskOpen} openSignal={openSignal} onSay={setSay} />
      {!askOpen && <RudyMinimap mode={mode} missions={missions} now={now} onFocus={fly} />}
      {progress && <RudyProgress missions={missions} onOpenMission={onSelect} onClose={() => setProgress(false)} />}
      {forces && <RudyForces onClose={() => setForces(false)} />}
      {perf && <div aria-label="Performance" className="pointer-events-none absolute right-3 top-3 rounded-full border border-white/30 bg-[#0b1726]/40 px-3 py-0.5 text-[11px] text-white shadow-lg backdrop-blur-xl">
        {Math.round(perf.fps)} fps · {perf.ms.toFixed(1)} ms · {perf.calls} draws · {sky.phase} · {sky.weather}
      </div>}
      <div className="pointer-events-none absolute left-3 top-3 rounded-full border border-white/35 bg-[#0b1726]/40 px-4 py-1.5 text-sm font-semibold text-white shadow-lg backdrop-blur-xl">
        {mode === 'cutaway' ? 'COMMAND SPIRE' : 'BATTLE MAP'} · {shown.length} of {missions.length} missions shown · {shown.filter((m) => m.status === 'blocked').length} incidents in view
      </div>
      {detail && <aside aria-label="Selected bot" tabIndex={0} className="rudy-reveal pointer-events-auto absolute bottom-4 left-3 top-24 z-10 w-[24rem] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-3xl shadow-2xl">
        {onCloseDetail && <button type="button" onClick={onCloseDetail} aria-label="Close details" className="sticky top-2 z-10 float-right m-2 rounded-full bg-[#0b1726]/80 px-2.5 py-1 text-sm text-white hover:bg-[#0b1726]">✕</button>}
        {detail}
      </aside>}
      {/* Glass drop-down (user: "no sidebars, just the world, a glass drop-down at the side with all the stuff"). */}
      <div className="pointer-events-none absolute right-3 top-12 flex flex-col items-end gap-2">
        <button type="button" aria-expanded={menuOpen} aria-controls="rudy-glass-menu" onClick={() => setMenuOpen((v) => !v)}
          className="pointer-events-auto rounded-2xl border border-white/30 bg-white/15 px-3 py-1.5 text-sm font-semibold text-white shadow-lg backdrop-blur-xl hover:bg-white/25">
          {menuOpen ? '✕ Close' : '☰ Menu'}
        </button>
        {menuOpen && <nav id="rudy-glass-menu" aria-label="Command menu"
          className="rudy-reveal pointer-events-auto w-60 space-y-1 rounded-3xl border border-white/30 bg-[#0b1726]/55 p-3 text-sm text-white shadow-2xl backdrop-blur-2xl">
          <p className="px-2 pb-1 text-[11px] uppercase tracking-[0.2em] text-white/70">View</p>
          <div role="group" aria-label="3D view" className="flex gap-1">
            {(['field', 'cutaway'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => choose(m)}
                className={`flex-1 rounded-xl px-2 py-1.5 ${mode === m ? 'bg-white text-[#0b1726]' : 'bg-white/10 hover:bg-white/20'}`}>
                {m === 'cutaway' ? 'Spire' : 'World map'}
              </button>
            ))}
          </div>
          <button type="button" aria-pressed={progress} onClick={() => { setProgress((v) => !v); setMenuOpen(false); }}
            className={`w-full rounded-xl px-3 py-2 text-left ${progress ? 'bg-[#4cd0a0] text-[#0b1726]' : 'bg-white/10 hover:bg-white/20'}`}>Progress · what is done and what bots can do</button>
          <button type="button" aria-pressed={forces} onClick={() => setForces((v) => !v)}
            className={`w-full rounded-xl px-3 py-2 text-left ${forces ? 'bg-[#ffc94d] text-[#0b1726]' : 'bg-white/10 hover:bg-white/20'}`}>Forces · models and usage</button>
          <p className="px-2 pb-1 pt-2 text-[11px] uppercase tracking-[0.2em] text-white/70">Go to</p>
          {([['Missions', '/missions'], ['Intelligence', '/intelligence'], ['Settings', '/settings']] as const).map(([label, to]) => (
            <button key={to} type="button" onClick={() => { setMenuOpen(false); setFull(false); navigate(to); }}
              className="w-full rounded-xl bg-white/10 px-3 py-2 text-left hover:bg-white/20">{label}</button>
          ))}
          {!immersive && <button type="button" aria-pressed={full} onClick={() => setFull((v) => !v)} aria-label={full ? 'Exit full window (Esc)' : 'Open full window'}
            className="w-full rounded-xl bg-white/10 px-3 py-2 text-left hover:bg-white/20">{full ? 'Exit full window' : 'Open full window'}</button>}
        </nav>}
      </div>
    </div>
  );
  return full ? createPortal(view, document.body) : view;
}

export default RudyWorld3D;
