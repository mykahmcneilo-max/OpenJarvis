import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { RudyMission } from '../../lib/rudy-feed';
import { departmentLabel, FLOOR_ASSIGNMENT_LIMIT } from './floor-layout';
import { buildWorld, statusColor, type Incident, type Structure, type Unit } from './world-layout';

// RUDY Command 3D, Field HQ district (D-031 WR2). Same props as RudyFloor so the page can swap them.

const NAVY = '#0a1424';
const CYAN = '#38e1ff';
const GOLD = '#ffc94d';

type Hover = { kind: 'unit' | 'structure' | 'incident'; id: string } | null;

export function hasWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function Controls() {
  const { camera, gl } = useThree();
  const controls = useMemo(() => {
    const c = new OrbitControls(camera, gl.domElement);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.maxPolarAngle = Math.PI * 0.42;
    c.minDistance = 10;
    c.maxDistance = 75;
    return c;
  }, [camera, gl]);
  useEffect(() => () => controls.dispose(), [controls]);
  useFrame(() => controls.update());
  return null;
}

function labelTexture(text: string, sub: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(8,18,34,0.78)';
    ctx.strokeStyle = 'rgba(56,225,255,0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(8, 8, 496, 112, 18);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e8f6ff';
    ctx.font = '600 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, 256, 60);
    ctx.fillStyle = '#7fd8ff';
    ctx.font = '30px system-ui, sans-serif';
    ctx.fillText(sub, 256, 100);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function Label({ text, sub, y }: { text: string; sub: string; y: number }) {
  const texture = useMemo(() => labelTexture(text, sub), [text, sub]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <sprite position={[0, y, 0]} scale={[4, 1, 1]}>
      <spriteMaterial map={texture} transparent depthWrite={false} />
    </sprite>
  );
}

function Mat({ color, emissive, intensity = 0, opacity = 1, metal = 0.1, rough = 0.6 }: {
  color: string; emissive?: string; intensity?: number; opacity?: number; metal?: number; rough?: number;
}) {
  return <meshStandardMaterial color={color} emissive={emissive ?? color} emissiveIntensity={intensity}
    transparent={opacity < 1} opacity={opacity} metalness={metal} roughness={rough} />;
}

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

function StructureView({ s, hovered, onHover, onPick }: {
  s: Structure; hovered: boolean; onHover: (h: Hover) => void; onPick: () => void;
}) {
  const tall = s.kind === 'command' ? 11.4 : s.kind === 'tower' ? 6.2 : 3.6;
  return (
    <group position={[s.pos[0], 0, s.pos[1]]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'structure', id: s.id }); }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} receiveShadow>
        <circleGeometry args={[s.kind === 'command' ? 5 : 3.6, 40]} />
        <meshStandardMaterial color={hovered ? '#14304d' : '#0b1829'} emissive={CYAN} emissiveIntensity={hovered ? 0.12 : 0.015} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
        <ringGeometry args={[s.kind === 'command' ? 4.85 : 3.45, s.kind === 'command' ? 5 : 3.6, 48]} />
        <meshBasicMaterial color={CYAN} transparent opacity={hovered ? 0.95 : 0.35} />
      </mesh>
      <Building s={s} />
      <Label text={s.label} sub={s.active ? `${s.active} active · ${s.officer}` : s.officer} y={tall} />
    </group>
  );
}

function UnitView({ unit, officer, selected, onHover, onPick, reduced }: {
  unit: Unit; officer?: boolean; selected: boolean; onHover: (h: Hover) => void; onPick: () => void; reduced: boolean;
}) {
  const root = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Mesh>(null);
  const legR = useRef<THREE.Mesh>(null);
  const arm = useRef<THREE.Mesh>(null);
  const glyph = useRef<THREE.Mesh>(null);
  const target = useMemo(() => new THREE.Vector3(unit.pos[0], 0, unit.pos[1]), [unit.pos]);
  const color = officer ? GOLD : statusColor(unit.mission.status);
  const working = unit.mission.status === 'working';
  useFrame(({ clock }, dt) => {
    const g = root.current;
    if (!g) return;
    const t = clock.elapsedTime + (unit.id.charCodeAt(0) % 10);
    const delta = target.clone().sub(g.position);
    const dist = delta.length();
    const moving = dist > 0.05 && !reduced;
    if (reduced) g.position.copy(target);
    else if (moving) {
      g.position.add(delta.multiplyScalar(Math.min(1, (3.2 * dt) / dist)));
      g.rotation.y = Math.atan2(target.x - g.position.x, target.z - g.position.z);
    } else g.rotation.y += (unit.facing - g.rotation.y) * Math.min(1, dt * 4);
    const swing = moving ? Math.sin(t * 10) * 0.6 : 0;
    if (legL.current) legL.current.rotation.x = swing;
    if (legR.current) legR.current.rotation.x = -swing;
    if (arm.current) arm.current.rotation.x = working && !moving && !reduced ? -0.9 + Math.sin(t * 9) * 0.5 : swing * 0.6;
    if (glyph.current && !reduced) {
      glyph.current.rotation.y = t * 1.6;
      glyph.current.position.y = 2.25 + Math.sin(t * 2) * 0.08;
    }
  });
  return (
    <group ref={root} position={[unit.pos[0], 0, unit.pos[1]]} scale={officer ? 1.35 : 1}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'unit', id: unit.id }); }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[0.42, selected ? 0.66 : 0.55, 28]} />
        <meshBasicMaterial color={selected ? '#ffffff' : color} transparent opacity={0.9} />
      </mesh>
      <mesh ref={legL} position={[-0.13, 0.42, 0]}><boxGeometry args={[0.16, 0.5, 0.18]} /><Mat color="#273244" /></mesh>
      <mesh ref={legR} position={[0.13, 0.42, 0]}><boxGeometry args={[0.16, 0.5, 0.18]} /><Mat color="#273244" /></mesh>
      <mesh position={[0, 0.95, 0]} castShadow><capsuleGeometry args={[0.26, 0.45, 4, 10]} /><Mat color={officer ? '#3d4d6b' : '#33465f'} metal={0.3} /></mesh>
      <mesh position={[0, 1.05, 0.25]}><boxGeometry args={[0.34, 0.06, 0.04]} /><Mat color={color} intensity={1.6} /></mesh>
      <mesh position={[0, 1.0, -0.27]}><boxGeometry args={[0.36, 0.42, 0.18]} /><Mat color="#1f2b3b" /></mesh>
      <mesh ref={arm} position={[0.34, 1.15, 0.02]}><boxGeometry args={[0.12, 0.45, 0.14]} /><Mat color="#33465f" /></mesh>
      <mesh position={[0, 1.55, 0]} castShadow><sphereGeometry args={[0.22, 16, 12]} /><Mat color="#c9d7ea" metal={0.4} rough={0.3} /></mesh>
      <mesh position={[0, 1.57, 0.17]}><boxGeometry args={[0.3, 0.08, 0.06]} /><Mat color={CYAN} intensity={2} /></mesh>
      <mesh ref={glyph} position={[0, 2.25, 0]}><octahedronGeometry args={[officer ? 0.2 : 0.14, 0]} /><Mat color={color} intensity={2.2} /></mesh>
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
    <group position={[inc.pos[0], 0, inc.pos[1]]}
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

function Scene({ missions, selectedId, onSelect, onStationSelect, hover, setHover, reduced }: {
  missions: RudyMission[]; selectedId: string | null; onSelect: (id: string) => void;
  onStationSelect: (id: string) => void; hover: Hover; setHover: (h: Hover) => void; reduced: boolean;
}) {
  const world = useMemo(() => buildWorld(missions), [missions]);
  return (
    <>
      <color attach="background" args={[NAVY]} />
      <fog attach="fog" args={[NAVY, 38, 80]} />
      <hemisphereLight args={['#9fd4ff', '#0b1220', 0.55]} />
      <directionalLight position={[18, 26, 10]} intensity={1.1} castShadow shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-24} shadow-camera-right={24} shadow-camera-top={24} shadow-camera-bottom={-24} />
      <spotLight position={[0, 22, 0]} angle={0.32} penumbra={0.6} intensity={140} distance={40} color="#bfeaff" />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[90, 90]} /><meshStandardMaterial color="#0c1a2c" /></mesh>
      <gridHelper args={[90, 45, '#16314f', '#10243b']} position={[0, 0.01, 0]} />
      <Roads structures={world.structures} />
      {world.structures.map((s) => (
        <StructureView key={s.id} s={s} hovered={hover?.kind === 'structure' && hover.id === s.id}
          onHover={setHover} onPick={() => onStationSelect(s.id)} />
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
      {world.incidents.map((inc) => (
        <IncidentView key={inc.id} inc={inc} reduced={reduced} onHover={setHover} onPick={() => onSelect(inc.missionId)} />
      ))}
      <Controls />
    </>
  );
}

const panel = 'pointer-events-none absolute right-3 top-3 w-72 rounded-xl border border-[#38e1ff]/60 bg-[#081426]/80 p-3 font-mono text-xs text-[#d8f3ff] shadow-[0_0_24px_rgba(56,225,255,0.25)] backdrop-blur-md';
const tag = 'mb-1 block text-[11px] tracking-[0.2em] text-[#38e1ff]';

function Inspector({ hover, selected, missions }: { hover: Hover; selected: RudyMission | undefined; missions: RudyMission[] }) {
  const world = useMemo(() => buildWorld(missions), [missions]);
  if (hover?.kind === 'structure') {
    const s = world.structures.find((x) => x.id === hover.id);
    if (!s) return null;
    const here = missions.filter((m) => (m.department || 'hq') === s.id);
    return (
      <aside className={panel} aria-live="polite">
        <span className={tag}>[ STRUCTURE ]</span>
        <p className="text-sm font-semibold">{s.label}</p>
        <p>Type {s.kind} · Officer {s.officer}</p>
        <p>{s.active} active · {here.filter((m) => m.status === 'done').length} done · {here.filter((m) => m.status === 'blocked').length} blocked</p>
        <p className="mt-1 text-[#7fd8ff]">Click to open its workers</p>
      </aside>
    );
  }
  const id = hover?.kind === 'unit' ? hover.id : hover?.kind === 'incident' ? hover.id.replace(/^incident-/, '') : selected?.id;
  const m = missions.find((x) => x.id === id);
  if (!m) return null;
  const total = m.total_steps;
  const done = Math.max(0, Math.min(m.step, total));
  return (
    <aside className={panel} aria-live="polite">
      <span className={tag}>[ STATUS ]</span>
      <p className="text-sm font-semibold">{m.worker ?? 'Unassigned worker'}</p>
      <p>Class {departmentLabel(m.department || 'hq')} · Status <span style={{ color: statusColor(m.status) }}>{m.status}</span></p>
      {typeof m.used_tokens === 'number' && <p>Tokens used {m.used_tokens.toLocaleString()}</p>}
      <span className={`${tag} mt-2`}>[ QUEST ]</span>
      <p className="font-semibold">{m.playbook}</p>
      {total > 0 ? <>
        <p>Step {Math.min(done + 1, total)} of {total}</p>
        <div className="mt-1 h-1.5 rounded bg-[#163050]"><div className="h-1.5 rounded bg-[#38e1ff]" style={{ width: `${(100 * done) / total}%` }} /></div>
      </> : <p>Step count unavailable</p>}
      {m.status === 'blocked' && <p className="mt-2 text-[#ff8a95]">Incident: blocked. Open Missions → Diagnose.</p>}
    </aside>
  );
}

export function RudyWorld3D({ missions, selectedId, onSelect, onStationSelect, onUnavailable }: {
  missions: RudyMission[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onStationSelect: (id: string) => void;
  onUnavailable: () => void;
}) {
  const [hover, setHover] = useState<Hover>(null);
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const supported = useMemo(hasWebGL, []);
  useEffect(() => { if (!supported) onUnavailable(); }, [supported, onUnavailable]);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const selected = missions.find((m) => m.id === selectedId);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!missions.length || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
    event.preventDefault();
    const i = missions.findIndex((m) => m.id === selectedId);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    onSelect(missions[(i + step + missions.length) % missions.length].id);
  }

  if (!supported) return null;
  return (
    <div className="relative h-[34rem] w-full overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[#38e1ff]"
      tabIndex={0} role="application" onKeyDown={onKeyDown}
      aria-label="RUDY Field HQ, 3D view. Use the left and right arrow keys to step through workers; the worker list button shows every worker as text.">
      <Canvas shadows dpr={[1, 2]} frameloop={visible ? 'always' : 'never'}
        camera={{ position: [27, 25, 27], fov: 42, near: 0.5, far: 200 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; }}
        onPointerMissed={() => setHover(null)}>
        <Scene missions={missions} selectedId={selectedId} onSelect={onSelect} onStationSelect={onStationSelect}
          hover={hover} setHover={setHover} reduced={reduced} />
      </Canvas>
      <Inspector hover={hover} selected={selected} missions={missions} />
      <div className="pointer-events-none absolute left-3 top-3 rounded-md border border-[#38e1ff]/40 bg-[#081426]/70 px-2 py-1 font-mono text-[11px] tracking-widest text-[#7fd8ff] backdrop-blur">
        FIELD HQ · {Math.min(missions.length, FLOOR_ASSIGNMENT_LIMIT)} of {missions.length} missions shown · {missions.slice(0, FLOOR_ASSIGNMENT_LIMIT).filter((m) => m.status === 'blocked').length} incidents
      </div>
    </div>
  );
}

export default RudyWorld3D;
