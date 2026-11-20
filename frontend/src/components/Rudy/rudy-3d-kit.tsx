import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { RudyMission } from '../../lib/rudy-feed';
import { departmentLabel } from './floor-layout';
import { buildWorld, statusColor } from './world-layout';

// Shared pieces of the RUDY Command 3D views (Field map and Cutaway spire).

export const NAVY = '#0a1424';
export const CYAN = '#38e1ff';
export const GOLD = '#ffc94d';

export type Hover = { kind: 'unit' | 'structure' | 'incident'; id: string } | null;
import type { Pose } from './cutaway-layout';

export type { Pose };

export function hasWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

export function Mat({ color, emissive, intensity = 0, opacity = 1, metal = 0.1, rough = 0.6 }: {
  color: string; emissive?: string; intensity?: number; opacity?: number; metal?: number; rough?: number;
}) {
  return <meshStandardMaterial color={color} emissive={emissive ?? color} emissiveIntensity={intensity}
    transparent={opacity < 1} opacity={opacity} metalness={metal} roughness={rough} />;
}

function labelTexture(text: string, sub: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(8,18,34,0.8)';
    ctx.strokeStyle = 'rgba(56,225,255,0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(8, 8, 496, 112, 18);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e8f6ff';
    ctx.font = '600 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, 256, 60, 470);
    ctx.fillStyle = '#7fd8ff';
    ctx.font = '30px system-ui, sans-serif';
    ctx.fillText(sub, 256, 100, 470);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function Label({ text, sub, position, scale = [4, 1] }: {
  text: string; sub: string; position: [number, number, number]; scale?: [number, number];
}) {
  const texture = useMemo(() => labelTexture(text, sub), [text, sub]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <sprite position={position} scale={[scale[0], scale[1], 1]}>
      <spriteMaterial map={texture} transparent depthWrite={false} />
    </sprite>
  );
}

/** Pan/zoom camera; rotation only where the view allows it (the Cutaway is a flat cross-section). */
export function Controls({ rotate = true, target = [0, 0, 0], minDistance = 10, maxDistance = 75 }: {
  rotate?: boolean; target?: [number, number, number]; minDistance?: number; maxDistance?: number;
}) {
  const { camera, gl } = useThree();
  const [tx, ty, tz] = target;
  const controls = useMemo(() => {
    const c = new OrbitControls(camera, gl.domElement);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.enableRotate = rotate;
    c.screenSpacePanning = true;
    c.maxPolarAngle = Math.PI * 0.42;
    if (!rotate) {
      c.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
      c.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
      c.maxPolarAngle = Math.PI;
    }
    c.minDistance = minDistance;
    c.maxDistance = maxDistance;
    c.target.set(tx, ty, tz);
    return c;
  }, [camera, gl, rotate, tx, ty, tz, minDistance, maxDistance]);
  useEffect(() => () => controls.dispose(), [controls]);
  useFrame(() => controls.update());
  return null;
}

// ── the agent (placeholder until WR1C's original character lands) ─────────────────────────
export type AgentRig = {
  body: RefObject<THREE.Group | null>;
  legL: RefObject<THREE.Mesh | null>;
  legR: RefObject<THREE.Mesh | null>;
  arm: RefObject<THREE.Mesh | null>;
  glyph: RefObject<THREE.Mesh | null>;
};

export function useAgentRig(): AgentRig {
  return {
    body: useRef<THREE.Group>(null), legL: useRef<THREE.Mesh>(null), legR: useRef<THREE.Mesh>(null),
    arm: useRef<THREE.Mesh>(null), glyph: useRef<THREE.Mesh>(null),
  };
}

export function AgentBody({ rig, color, officer = false, selected = false }: {
  rig: AgentRig; color: string; officer?: boolean; selected?: boolean;
}) {
  return (
    <group ref={rig.body}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[0.42, selected ? 0.66 : 0.55, 28]} />
        <meshBasicMaterial color={selected ? '#ffffff' : color} transparent opacity={0.9} />
      </mesh>
      <mesh ref={rig.legL} position={[-0.13, 0.42, 0]}><boxGeometry args={[0.16, 0.5, 0.18]} /><Mat color="#273244" /></mesh>
      <mesh ref={rig.legR} position={[0.13, 0.42, 0]}><boxGeometry args={[0.16, 0.5, 0.18]} /><Mat color="#273244" /></mesh>
      <mesh position={[0, 0.95, 0]} castShadow><capsuleGeometry args={[0.26, 0.45, 4, 10]} /><Mat color={officer ? '#3d4d6b' : '#33465f'} metal={0.3} /></mesh>
      <mesh position={[0, 1.05, 0.25]}><boxGeometry args={[0.34, 0.06, 0.04]} /><Mat color={color} intensity={1.6} /></mesh>
      <mesh position={[0, 1.0, -0.27]}><boxGeometry args={[0.36, 0.42, 0.18]} /><Mat color="#1f2b3b" /></mesh>
      <mesh ref={rig.arm} position={[0.34, 1.15, 0.02]}><boxGeometry args={[0.12, 0.45, 0.14]} /><Mat color="#33465f" /></mesh>
      <mesh position={[0, 1.55, 0]} castShadow><sphereGeometry args={[0.22, 16, 12]} /><Mat color="#c9d7ea" metal={0.4} rough={0.3} /></mesh>
      <mesh position={[0, 1.57, 0.17]}><boxGeometry args={[0.3, 0.08, 0.06]} /><Mat color={CYAN} intensity={2} /></mesh>
      <mesh ref={rig.glyph} position={[0, 2.25, 0]}><octahedronGeometry args={[officer ? 0.2 : 0.14, 0]} /><Mat color={color} intensity={2.2} /></mesh>
    </group>
  );
}

/** One frame of the agent's animation: walk cycle while moving, otherwise its pose. */
export function animateAgent(rig: AgentRig, t: number, moving: boolean, pose: Pose, reduced: boolean) {
  const swing = moving && !reduced ? Math.sin(t * 10) * 0.6 : 0;
  if (rig.legL.current) rig.legL.current.rotation.x = swing;
  if (rig.legR.current) rig.legR.current.rotation.x = -swing;
  const arm = rig.arm.current;
  if (arm) {
    if (moving || reduced) arm.rotation.x = swing * 0.6;
    else if (pose === 'work') arm.rotation.x = -0.9 + Math.sin(t * 9) * 0.5;
    else if (pose === 'alarm') arm.rotation.x = -1.7 + Math.sin(t * 7) * 0.25;
    else if (pose === 'review') arm.rotation.x = -0.5 + Math.sin(t * 2) * 0.1;
    else arm.rotation.x = Math.sin(t * 1.3) * 0.08;
  }
  const body = rig.body.current;
  if (body) {
    const hop = pose === 'rest' && !moving && !reduced && t % 7 < 0.6 ? Math.sin((t % 7) / 0.6 * Math.PI) * 0.22 : 0;
    const pace = pose === 'idle' && !moving && !reduced ? Math.sin(t * 0.45) * 0.5 : 0;
    body.position.set(pace, hop, 0);
  }
  const glyph = rig.glyph.current;
  if (glyph && !reduced) {
    glyph.rotation.y = t * 1.6;
    glyph.position.y = 2.25 + Math.sin(t * 2) * 0.08;
  }
}

// ── the glass status window ───────────────────────────────────────────────────────────────
const panel = 'pointer-events-none absolute right-3 top-3 w-72 rounded-xl border border-[#38e1ff]/60 bg-[#081426]/80 p-3 font-mono text-xs text-[#d8f3ff] shadow-[0_0_24px_rgba(56,225,255,0.25)] backdrop-blur-md';
const tag = 'mb-1 block text-[11px] tracking-[0.2em] text-[#38e1ff]';

export function Inspector({ hover, selected, missions }: { hover: Hover; selected: RudyMission | undefined; missions: RudyMission[] }) {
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
