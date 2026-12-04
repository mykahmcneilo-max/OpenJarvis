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
import { RudyAskWidget } from './RudyAskWidget';
import { RudyForces } from './RudyForces';
import { RudyHexTerrain } from './RudyHexTerrain';
import { RudyCulture } from './RudyCulture';
import { landmarks } from './culture-layout';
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
import { BIOMES, BIOME_IDS, ISLANDS, cityBuildings, islandById, placeStations, type BiomeId } from './biome-layout';
import { isLand, type IslandKey } from './island-shape';
import { deskSlot, lingerSeconds, spatialMode, wanderPoint } from './spatial-state';
import { buildTowns } from './town-layout';
import { RudyTownFolk } from './RudyTownFolk';
import { RudyBridges } from './RudyBridges';
import { PIER_POS } from './harbor-layout';
import { RudyCity } from './RudyCity';
import { teamColor, teamFor } from './RudyKayKit';
import { MilitaryBase } from './RudyMilitary';
import { RudyMinimap } from './RudyMinimap';
import {
  AgentBody, animateAgent, Controls, CYAN, GOLD, hasWebGL, Inspector, Label, Mat, PerfProbe, SkyFx, skyFor, useAgentRig,
  type Focus, type Hover, type Sky,
} from './rudy-3d-kit';
import { buildWorld, officerFor, statusColor, type Structure, type Unit } from './world-layout';

// RUDY Command 3D (D-031 / D-033). Two views of the same live missions: the Cutaway command spire
// (default) and the Field HQ map. Same props as RudyFloor so the page can swap them.

type Mode = 'cutaway' | 'field';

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

/** Buildings read about 1.3 to 1.5 times bigger than the first draft; units keep their size. */
const BASE_SCALE = 1.4;
const HQ_SCALE = 1.3;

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
        <ringGeometry args={[s.kind === 'command' ? 4.9 : 3.7, s.kind === 'command' ? 5.1 : 3.9, 6]} />
        <meshBasicMaterial color={teamColor[teamFor(s.officer)]} transparent opacity={hovered ? 0.95 : 0.4} />
      </mesh>
      <group ref={body}><Suspense fallback={<Building s={s} />}>
        <group scale={s.kind === 'command' ? HQ_SCALE : BASE_SCALE}><MilitaryBase kind={s.kind} team={teamFor(s.officer)} /></group>
      </Suspense></group>
      {(hovered || s.kind === 'command') && <Label text={s.label} sub={s.active ? `${s.active} active · ${s.officer}` : s.officer} position={[0, labelY(top), 0]} />}
    </group>
  );
}

/** Soldiers and bots read big enough to see and click from the battle-map camera. Spatial states (BagIdea Office):
 *  a working bot sits at its desk typing, a queued or waiting bot strolls slowly near its desk, a finished one stands by. */
const UNIT_SCALE = 3.2;
const WALK_SPEED = 5.2;
const WANDER_SPEED = 1.5; // a slow stroll, so idle reads as idle and not as busy
const SCRATCH = new THREE.Vector3(); // reused every frame instead of a clone per unit per frame
const DESK_TOP_GEO = new THREE.BoxGeometry(1, 0.08, 0.55);
const DESK_LEG_GEO = new THREE.BoxGeometry(0.07, 1, 0.07);
const DESK_SCREEN_GEO = new THREE.BoxGeometry(0.5, 0.32, 0.04);
const DESK_WOOD = new THREE.MeshStandardMaterial({ color: '#c89a6a', roughness: 0.55 });
const DESK_LEG = new THREE.MeshStandardMaterial({ color: '#5a4636', roughness: 0.7 });
const DESK_SIZE = UNIT_SCALE * 0.85;
const DESK_H = UNIT_SCALE * 0.5;

/** The bot's desk at its post: warm wood top, dark legs and a screen that glows in the status colour while it works. */
function UnitDesk({ pos, facing, color, lit }: { pos: THREE.Vector3; facing: number; color: string; lit: boolean }) {
  const screen = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1d2430', emissive: color, emissiveIntensity: lit ? 1.4 : 0.15, roughness: 0.3 }), [color, lit]);
  useEffect(() => () => screen.dispose(), [screen]);
  const off = UNIT_SCALE * 0.5; // in front of the seat, toward the station it faces
  return (
    <group position={[pos.x + Math.sin(facing) * off, pos.y, pos.z + Math.cos(facing) * off]} rotation={[0, facing, 0]} scale={DESK_SIZE}>
      <mesh geometry={DESK_TOP_GEO} material={DESK_WOOD} position={[0, DESK_H / DESK_SIZE, 0]} castShadow receiveShadow dispose={null} />
      {[[-0.44, -0.22], [0.44, -0.22], [-0.44, 0.22], [0.44, 0.22]].map(([x, z]) => (
        <mesh key={`${x}${z}`} geometry={DESK_LEG_GEO} material={DESK_LEG} position={[x, DESK_H / DESK_SIZE / 2, z]} scale={[1, DESK_H / DESK_SIZE, 1]} castShadow dispose={null} />
      ))}
      <mesh geometry={DESK_SCREEN_GEO} material={screen} position={[0, DESK_H / DESK_SIZE + 0.2, 0.16]} castShadow dispose={null} />
      {lit && <pointLight color={color} intensity={6} distance={UNIT_SCALE * 1.6} position={[0, DESK_H / DESK_SIZE + 0.3, -0.1]} />}
    </group>
  );
}

type Act = 'walk' | 'work' | 'wait' | 'idle';

function UnitView({ unit, officer, selected, onHover, onPick, reduced }: {
  unit: Unit; officer?: boolean; selected: boolean; onHover: (h: Hover) => void; onPick: () => void; reduced: boolean;
}) {
  const root = useRef<THREE.Group>(null);
  const rig = useAgentRig();
  const [act, setAct] = useState<Act>('wait');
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
  // A stuck mission just waits on the map: no alarm colour or pose (troubleshooting lives elsewhere).
  const status = unit.mission.status === 'blocked' ? 'waiting' : unit.mission.status;
  const color = officer ? GOLD : statusColor(status);
  const mode = spatialMode(status, officer);
  const working = mode === 'desk';
  const stroll = useRef({ n: 0, left: lingerSeconds(unit.id, 0), goal: target.clone() });
  // Any change of state sends the bot home to its desk first; a wanderer then sets off again from there.
  useEffect(() => { const S = stroll.current; S.goal.copy(target); S.left = lingerSeconds(unit.id, S.n); }, [mode, target, unit.id]);
  useFrame(({ clock }, dt) => {
    const g = root.current;
    if (!g) return;
    const t = clock.elapsedTime + (unit.id.charCodeAt(0) % 10);
    const S = stroll.current;
    if (mode === 'wander' && !reduced) {
      if (SCRATCH.copy(S.goal).sub(g.position).length() < 0.2 && (S.left -= dt) <= 0) {
        S.n += 1;
        // Every third stop is back at the desk, so a wanderer keeps returning to its seat.
        const [x, z] = S.n % 3 === 0 ? [tx, tz] : wanderPoint([tx, tz], unit.id, S.n, isLand);
        S.goal.set(x, terrainHeightAt(x, z), z);
        S.left = lingerSeconds(unit.id, S.n);
      }
    } else S.goal.copy(target);
    const delta = SCRATCH.copy(S.goal).sub(g.position);
    const dist = delta.length();
    const moving = dist > 0.05 && !reduced;
    const next: Act = moving ? 'walk' : officer ? 'idle' : working ? 'work' : mode === 'wander' ? 'idle' : 'wait';
    if (next !== act) setAct(next);
    if (moving) {
      const speed = mode === 'wander' ? WANDER_SPEED : WALK_SPEED;
      g.position.add(delta.multiplyScalar(Math.min(1, (speed * dt) / dist)));
      g.rotation.y = Math.atan2(S.goal.x - g.position.x, S.goal.z - g.position.z);
    } else g.rotation.y += (unit.facing - g.rotation.y) * Math.min(1, dt * 4);
    animateAgent(rig, t, moving, officer ? 'review' : working ? 'work' : 'idle', reduced);
  });
  return (
    <>
      {!officer && <UnitDesk pos={target} facing={unit.facing} color={color} lit={working} />}
      <group ref={root}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'unit', id: unit.id }); }}
        onPointerOut={() => onHover(null)}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}>
        <mesh geometry={HIT_GEO} material={HIT_MAT} position={[0, 1.5, 0]} scale={UNIT_SCALE / 1.9} dispose={null} />
        <ContactShadow radius={(officer ? 0.7 : 0.6) * UNIT_SCALE} />
        <Suspense fallback={<group scale={UNIT_SCALE}><AgentBody rig={rig} color={color} officer={officer} selected={selected} /></group>}>
          <RudyGlbAgent clip={act === 'walk' ? 'walk' : act === 'work' ? 'work' : act === 'idle' ? 'idle' : 'wait'}
            tint={teamColor[teamFor(officerFor(unit.station))]} scale={(officer ? 0.8 : 0.72) * UNIT_SCALE} officer={officer} />
        </Suspense>
      </group>
    </>
  );
}

const HIT_GEO = new THREE.CylinderGeometry(1.15, 1.15, 3.2, 8); // shared invisible click/hover target for every unit
const HIT_MAT = new THREE.MeshBasicMaterial({ visible: false });
const noop = () => undefined;

/** Default camera: high and back enough to frame all five islands and the bridges between them. */
const HOME_CAM: [number, number, number] = [0, 285, 265];

/** One plain-words banner per island so the map says what each region is for. */
function Biomes() {
  return <>{BIOME_IDS.map((id: BiomeId) => {
    const b = BIOMES[id]; const [x, z] = islandById(id).center;
    return <Label key={id} text={`${b.title} · ${b.purpose}`} sub={b.sub} position={[x, 22, z]} scale={[30, 6.5]} />;
  })}</>;
}

function FieldScene({ missions, selectedId, onSelect, onStationSelect, hover, setHover, reduced, focus, onFocus, sky, forces, now, general }: {
  missions: RudyMission[]; selectedId: string | null; onSelect: (id: string) => void; forces: Force[]; now: number;
  onStationSelect: (id: string) => void; hover: Hover; setHover: (h: Hover) => void; reduced: boolean;
  focus: Focus; onFocus: (at: [number, number, number]) => void; sky: Sky;
  general: { overlay: RefObject<HTMLDivElement | null>; onOpen: () => void };
}) {
  const world = useMemo(() => {
    const base = buildWorld(missions);
    // Biomes: each division's station sits in the biome that owns its work; soldiers move with their station.
    const placed = placeStations(base.structures);
    const shift = new Map(base.structures.map((st) => { const p = placed.get(st.id) ?? st.pos; return [st.id, [p[0] - st.pos[0], p[1] - st.pos[1]] as [number, number]]; }));
    const w = {
      structures: base.structures.map((st) => ({ ...st, pos: placed.get(st.id) ?? st.pos })),
      units: base.units.map((u) => { const d = shift.get(u.station) ?? [0, 0]; return { ...u, pos: [u.pos[0] + d[0], u.pos[1] + d[1]] as [number, number] }; }),
    };
    // Spatial states (BagIdea Office): every bot owns a desk in a tidy block in front of its station, ordered by
    // mission id so a bot keeps its desk when its status changes. Blocks open toward the island's middle (HQ's toward
    // the camera), which keeps them on land and in view.
    const at = new Map(w.structures.map((s) => [s.id, s.pos]));
    const byStation = new Map<string, string[]>();
    for (const u of w.units) byStation.set(u.station, [...(byStation.get(u.station) ?? []), u.id]);
    for (const ids of byStation.values()) ids.sort();
    const spread = (u: Unit): Unit => {
      const [sx, sz] = at.get(u.station) ?? [0, 0];
      const isl = ISLANDS.reduce((b, i) => (Math.hypot(i.center[0] - sx, i.center[1] - sz) < Math.hypot(b.center[0] - sx, b.center[1] - sz) ? i : b));
      const away = Math.hypot(isl.center[0] - sx, isl.center[1] - sz) < 6 ? Math.PI / 2 : Math.atan2(isl.center[1] - sz, isl.center[0] - sx);
      const ids = byStation.get(u.station)!;
      const { pos, facing } = deskSlot([sx, sz], away, ids.indexOf(u.id), ids.length);
      return { ...u, pos, facing };
    };
    const units = w.units.map(spread);
    return { ...w, units };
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
    { id: 'harbor', label: 'Harbor', kind: 'camp' as const, pos: PIER_POS, officer: '', active: 0 },
    ...landmarks().map((l) => ({ id: l.id, label: l.kind, kind: 'camp' as const, pos: l.pos, officer: '', active: 0 }))],
  [world.structures, allies.embassies]);
  // The towns: streets and houses on every island, kept clear of stations, landmarks, embassies, the KayKit city ring
  // and every bot's desk.
  const town = useMemo(() => buildTowns(
    world.structures.map((st) => st.pos), landmarks().map((l) => l.pos),
    [...allies.embassies.map((e) => e.pos), GENERAL_POS, PIER_POS, ...cityBuildings().map((b) => b.pos), ...world.units.map((u) => u.pos)]),
  [world.structures, allies.embassies, world.units]);
  const workingBy = useMemo(() => {
    const out: Partial<Record<IslandKey, number>> = {};
    for (const u of world.units) {
      if (u.mission.status !== 'working') continue;
      const isl = ISLANDS.reduce((b, i) => (Math.hypot(i.center[0] - u.pos[0], i.center[1] - u.pos[1]) < Math.hypot(b.center[0] - u.pos[0], b.center[1] - u.pos[1]) ? i : b));
      out[isl.id as IslandKey] = (out[isl.id as IslandKey] ?? 0) + 1;
    }
    return out;
  }, [world.units]);
  const clearAll = useMemo(() => ({ structures: terrainClear, keep: town.keepClear }), [terrainClear, town]);
  return (
    <>
      <color attach="background" args={['#a9cfe6']} />
      <fog attach="fog" args={['#a9cfe6', 380, 1000]} />
      <RudySea reduced={reduced} />
      <RudyFoam reduced={reduced} />
      <hemisphereLight args={['#e4f3ff', '#4a3a28', 0.7 + sky.light * 0.5]} />
      <SkyFx sky={sky} reduced={reduced} box={{ x: 150, y0: 0, y1: 40, z0: -150, z1: 150 }} />
      <directionalLight position={[-20, 32, 14]} intensity={1.2 + sky.light * 1.2} color="#ffe3bd" castShadow shadow-mapSize={[4096, 4096]}
        shadow-bias={-0.0004} shadow-camera-left={-180} shadow-camera-right={180} shadow-camera-top={180} shadow-camera-bottom={-180} />
      <directionalLight position={[26, 14, -18]} intensity={0.35 + sky.light * 0.25} color="#a9c8ff" />
      <Suspense fallback={<mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><circleGeometry args={[30, 6]} /><meshStandardMaterial color="#6f9a4c" /></mesh>}>
        <RudyHexTerrain structures={clearAll.structures} keepClear={clearAll.keep} />
      </Suspense>
      <Suspense fallback={null}>
        <RudyBaseDressing structures={world.structures} />
      </Suspense>
      <Biomes />
      <RudyBridges />
      <RudyCulture extra={town.prims} />
      <RudyCity reduced={reduced} />
      <RudyTownFolk streets={town.streets} working={workingBy} reduced={reduced} />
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
        const r = s.kind === 'command' ? 7.2 : 5.8;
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
      {bursts.map((b) => <RudyBurst key={b.id} at={b.at} reduced={reduced} onDone={() => dropBurst(b.id)} />)}
      <IntroSweep home={HOME_CAM} reduced={reduced} />
      <Controls focus={focus} focusDistance={16} minDistance={4} maxDistance={520} reduced={reduced} />
    </>
  );
}

function readMode(): Mode {
  // The cutaway "Spire" view is retired: the world map is the only view (a stored 'cutaway' is ignored).
  return 'field';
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
  const [mode] = useState<Mode>(readMode);
  const [focus, setFocus] = useState<Focus>(null);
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
    return skyFor(new Date().getHours(), 0, open.length) // no stormy 'something is stuck' weather;
  }, [missions]);
  const fly = (at: [number, number, number]) => setFocus((f) => ({ at, n: (f?.n ?? 0) + 1 }));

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
      aria-label={`RUDY Command, ${mode === 'cutaway' ? 'field map' : 'field map'} 3D view. Use the left and right arrow keys to step through workers; the worker list button shows every worker as text.`}>
      <Canvas key={mode} shadows={mode === 'field' ? 'soft' : false} dpr={[1, 1.5]} frameloop={visible ? 'always' : 'never'}
        camera={mode === 'cutaway'
          ? { position: cutCam.position, fov: cutCam.fov, near: 0.5, far: 300 }
          : { position: HOME_CAM, fov: 40, near: 0.3, far: 1600 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; }}
        onPointerMissed={() => setHover(null)}>
        {mode === 'cutaway'
          ? <CutawayScene missions={missions} selectedId={selectedId} onSelect={onSelect} onStationSelect={onStationSelect}
              hover={hover} setHover={setHover} reduced={reduced} now={now} focus={focus} onFocus={fly} sky={sky} />
          : <FieldScene missions={missions} selectedId={selectedId} onSelect={onSelect} onStationSelect={onStationSelect}
              hover={hover} setHover={setHover} reduced={reduced} focus={focus} onFocus={fly} sky={sky} forces={allied} now={now}
              general={{ overlay: generalOverlay, onOpen: openChat }} />}
        <PerfProbe onSample={noop} />
      </Canvas>
      <Inspector hover={hover} selected={hover || keyInspect ? selected : undefined} missions={missions} />
      {mode === 'field' && <RudyGeneralOverlay overlay={generalOverlay} say={say} onOpen={openChat} />}
      <RudyAskWidget missions={missions} onOpen={onSelect} onOpenChange={setAskOpen} openSignal={openSignal} onSay={setSay} />
      {!askOpen && <RudyMinimap mode={mode} missions={missions} now={now} onFocus={fly} />}
      {progress && <RudyProgress missions={missions} onOpenMission={onSelect} onClose={() => setProgress(false)} />}
      {forces && <RudyForces onClose={() => setForces(false)} />}
      <div className="pointer-events-none absolute left-3 top-3 rounded-full border border-white/35 bg-[#0b1726]/40 px-4 py-1.5 text-sm font-semibold text-white shadow-lg backdrop-blur-xl">
        {mode === 'cutaway' ? 'BATTLE MAP' : 'BATTLE MAP'} · {shown.length} of {missions.length} missions shown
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
