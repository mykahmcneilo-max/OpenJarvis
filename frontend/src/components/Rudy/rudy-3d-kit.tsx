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
    // Glass pill to match the HUD (user: "that glassy look looks great"): frosted fill, top sheen, soft white rim.
    ctx.beginPath();
    ctx.roundRect(8, 8, 496, 112, 56);
    const fill = ctx.createLinearGradient(0, 8, 0, 120);
    fill.addColorStop(0, 'rgba(255,255,255,0.42)');
    fill.addColorStop(0.5, 'rgba(120,150,180,0.38)');
    fill.addColorStop(1, 'rgba(11,23,38,0.55)');
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, 256, 60, 460);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.font = '500 30px system-ui, sans-serif';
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

export type Focus = { at: [number, number, number]; n: number; pos?: [number, number, number] } | null;

/** Pan/zoom camera; rotation only where the view allows it (the Cutaway is a flat cross-section).
 *  `focus` flies the camera to a spot (minimap click or double-click); any drag cancels the flight. */
export function Controls({ rotate = true, target = [0, 0, 0], minDistance = 10, maxDistance = 75, focus = null, focusDistance = 16, reduced = false }: {
  rotate?: boolean; target?: [number, number, number]; minDistance?: number; maxDistance?: number;
  focus?: Focus; focusDistance?: number; reduced?: boolean;
}) {
  const { camera, gl } = useThree();
  const [tx, ty, tz] = target;
  const goal = useRef<{ t: THREE.Vector3; c: THREE.Vector3 } | null>(null);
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
    c.addEventListener('start', () => { goal.current = null; });
    return c;
  }, [camera, gl, rotate, tx, ty, tz, minDistance, maxDistance]);
  useEffect(() => () => controls.dispose(), [controls]);
  const n = focus?.n;
  useEffect(() => {
    if (!focus) return;
    const t = new THREE.Vector3(...focus.at);
    const dir = camera.position.clone().sub(controls.target).normalize();
    const c = focus.pos ? new THREE.Vector3(...focus.pos) : t.clone().add(dir.multiplyScalar(focusDistance));
    if (reduced) {
      controls.target.copy(t);
      camera.position.copy(c);
      goal.current = null;
    } else goal.current = { t, c };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
  useFrame(() => {
    const g = goal.current;
    if (g) {
      controls.target.lerp(g.t, 0.1);
      camera.position.lerp(g.c, 0.1);
      if (camera.position.distanceTo(g.c) < 0.05) goal.current = null;
    }
    controls.update();
  });
  return null;
}

// ── sky: day/night from local time, weather from mission health ─────────────────────────────
export type Weather = 'calm' | 'rain' | 'storm';
export type Sky = { phase: 'day' | 'dusk' | 'night'; weather: Weather; bg: string; light: number };

export function skyFor(hour: number, blocked: number, open: number): Sky {
  const phase = hour >= 7 && hour < 18 ? 'day' : (hour >= 18 && hour < 20) || (hour >= 5 && hour < 7) ? 'dusk' : 'night';
  const share = blocked / Math.max(1, open);
  const weather: Weather = blocked >= 5 && share >= 0.25 ? 'storm' : blocked > 0 ? 'rain' : 'calm';
  const bg = weather === 'storm' ? '#0a1119' : phase === 'day' ? '#14324f' : phase === 'dusk' ? '#24193a' : '#070f1d';
  return { phase, weather, bg, light: phase === 'day' ? 0.85 : phase === 'dusk' ? 0.55 : 0.32 };
}

export function SkyFx({ sky, box, reduced }: { sky: Sky; box: { x: number; y0: number; y1: number; z0: number; z1: number }; reduced: boolean }) {
  const count = sky.weather === 'storm' ? 900 : sky.weather === 'rain' ? 350 : 0;
  const drops = useMemo(() => {
    const a = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = (k: number) => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
      a[i * 3] = (r(1) - 0.5) * box.x * 2;
      a[i * 3 + 1] = box.y0 + r(2) * (box.y1 - box.y0);
      a[i * 3 + 2] = box.z0 + r(3) * (box.z1 - box.z0);
    }
    return a;
  }, [count, box.x, box.y0, box.y1, box.z0, box.z1]);
  const stars = useMemo(() => {
    const a = new Float32Array(160 * 3);
    for (let i = 0; i < 160; i++) {
      const r = (k: number) => ((Math.sin(i * 45.164 + k * 94.673) * 23421.631) % 1 + 1) % 1;
      a[i * 3] = (r(1) - 0.5) * box.x * 3;
      a[i * 3 + 1] = box.y1 * 0.4 + r(2) * box.y1 * 1.2;
      a[i * 3 + 2] = box.z0 - 20;
    }
    return a;
  }, [box.x, box.y1, box.z0]);
  const rain = useRef<THREE.BufferAttribute>(null);
  const flash = useRef<THREE.AmbientLight>(null);
  useFrame(({ clock }, dt) => {
    if (reduced) return;
    const attr = rain.current;
    if (attr) {
      const arr = attr.array as Float32Array;
      for (let i = 0; i < count; i++) {
        arr[i * 3 + 1] -= dt * (sky.weather === 'storm' ? 26 : 18);
        if (arr[i * 3 + 1] < box.y0) arr[i * 3 + 1] = box.y1;
      }
      attr.needsUpdate = true;
    }
    if (flash.current) {
      const t = clock.elapsedTime % 9;
      flash.current.intensity = sky.weather === 'storm' && (t < 0.08 || (t > 0.18 && t < 0.24)) ? 2.4 : 0;
    }
  });
  return (
    <group>
      {sky.phase !== 'day' && sky.weather !== 'storm' && <points>
        <bufferGeometry><bufferAttribute attach="attributes-position" args={[stars, 3]} /></bufferGeometry>
        <pointsMaterial color="#cfe8ff" size={0.12} sizeAttenuation transparent opacity={0.8} />
      </points>}
      {count > 0 && <points>
        <bufferGeometry><bufferAttribute ref={rain} attach="attributes-position" args={[drops, 3]} /></bufferGeometry>
        <pointsMaterial color="#8fc8ff" size={0.07} sizeAttenuation transparent opacity={0.55} />
      </points>}
      <ambientLight ref={flash} color="#cfe6ff" intensity={0} />
    </group>
  );
}

// ── performance probe (WR4): fps, frame time and draw calls, sampled twice a second ─────────
export type PerfSample = { fps: number; ms: number; calls: number; geometries?: number; textures?: number };

export function PerfProbe({ onSample }: { onSample: (s: PerfSample) => void }) {
  const acc = useRef({ frames: 0, time: 0 });
  useFrame(({ gl }, dt) => {
    const a = acc.current;
    a.frames += 1;
    a.time += dt;
    if (a.time >= 0.5) {
      const sample = { fps: a.frames / a.time, ms: (1000 * a.time) / a.frames, calls: gl.info.render.calls, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures };
      (window as unknown as { __rudyPerf?: PerfSample }).__rudyPerf = sample;
      onSample(sample);
      a.frames = 0;
      a.time = 0;
    }
  });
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
// Dark pill card, like the SAMS agent office UI (user's saved TikTok, 2026-12-04).
const panel = 'rudy-reveal pointer-events-none absolute right-3 top-16 w-72 rounded-3xl border border-[#c9b880]/25 bg-[#191c13]/94 p-4 text-[13px] text-[#e6dcc0]/85 shadow-[0_20px_60px_rgba(0,0,0,0.55)] backdrop-blur-2xl';
const tag = 'mb-1 block text-[11px] font-medium uppercase tracking-[0.16em] text-white/45';

export function Inspector({ hover, selected, missions }: { hover: Hover; selected: RudyMission | undefined; missions: RudyMission[] }) {
  const world = useMemo(() => buildWorld(missions), [missions]);
  if (hover?.kind === 'structure') {
    const s = world.structures.find((x) => x.id === hover.id);
    if (!s) return null;
    const here = missions.filter((m) => (m.department || 'hq') === s.id);
    return (
      <aside key={`s-${s.id}`} className={panel} aria-live="polite">
        <span className={tag} aria-label="Unit section" title="Unit Section">Unit</span>
        <p className="text-base font-semibold text-white">{s.label}</p>
        <p>Type {s.kind} · Officer {s.officer}</p>
        <p>{s.active} active · {here.filter((m) => m.status === 'done').length} done</p>
        <p className="mt-1 text-[#6ff3ff]">Click to open its workers</p>
      </aside>
    );
  }
  const id = hover?.kind === 'unit' ? hover.id : hover?.kind === 'incident' ? hover.id.replace(/^incident-/, '') : selected?.id;
  const m = missions.find((x) => x.id === id);
  if (!m) return null;
  const total = m.total_steps;
  const done = Math.max(0, Math.min(m.step, total));
  return (
    <aside key={`m-${m.id}`} className={panel} aria-live="polite">
      <p className="flex items-center gap-2 text-base font-semibold text-white"><i className="size-2.5 rounded-full" style={{ background: statusColor(m.status) }} aria-label="Worker status icon" />{m.worker ?? 'Unassigned worker'}</p>
      <p className="mt-0.5">{departmentLabel(m.department || 'hq')} · <span style={{ color: statusColor(m.status) }}>{m.status}</span></p>
      {typeof m.used_tokens === 'number' && <p>Tokens used {m.used_tokens.toLocaleString()}</p>}
      <span className={`${tag} mt-3`}>Mission</span>
      <p className="font-semibold text-white">{m.playbook}</p>
      {total > 0 ? <>
        <p>Step {Math.min(done + 1, total)} of {total}</p>
        <div className="mt-1.5 h-1.5 rounded-full bg-white/10"><div className="rudy-bar h-1.5 rounded-full bg-[#a6ff7a]" style={{ width: `${(100 * done) / total}%` }} /></div>
      </> : <p>Step count unavailable</p>}
    </aside>
  );
}
