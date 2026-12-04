import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { RudyMission } from '../../lib/rudy-feed';
import { Controls, type Focus, type Hover } from './rudy-3d-kit';
import { FACING, planOffice, route, tagName, type BotPlan, type OfficePlan, type Room, type Vec2 } from './office-layout';
import { statusColor } from './world-layout';

// RUDY Office, restyled after the agent office in the user's saved TikToks (the "SAMS office" video, 2026-12-04):
// a dark charcoal floor, every room a floor plate outlined by a glowing neon edge, dark pill labels with a coloured
// dot, sparse white furniture, and small glossy colour-coded bots with black visors and cyan eyes. No walls, no wood.
// Working bots type at their desk, bots that need a yes queue at Approvals, queued bots hang out in the Lounge.

// ── shared materials and geometry (one copy for every desk and bot) ────────────────────────────────────────────────
const phys = (color: string, rough = 0.55, extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: rough, ...extra });
const M = {
  ground: phys('#0e0f12', 0.9),
  corridor: phys('#17181c', 0.7),
  plate: phys('#1d1e23', 0.5, { clearcoat: 0.4, clearcoatRoughness: 0.35 }),
  plateApprovals: phys('#221f1b', 0.5, { clearcoat: 0.4, clearcoatRoughness: 0.35 }),
  plateLounge: phys('#1b2023', 0.5, { clearcoat: 0.4, clearcoatRoughness: 0.35 }),
  white: phys('#e4e4e1', 0.3, { clearcoat: 0.9, clearcoatRoughness: 0.15 }),
  pale: phys('#d9dadc', 0.4, { clearcoat: 0.5 }),
  dark: phys('#16171b', 0.3, { clearcoat: 0.8, clearcoatRoughness: 0.1 }),
  metal: phys('#8d9097', 0.3, { metalness: 0.8 }),
  fabric: phys('#d8d4cc', 0.9, { sheen: 1, sheenColor: new THREE.Color('#ffffff') }),
  rug: phys('#2e3242', 0.95),
  rugTeal: phys('#24403d', 0.95),
  pot: phys('#ecebe7', 0.4, { clearcoat: 0.6 }),
  leaf: phys('#4f9a4c', 0.55),
  leafDark: phys('#2f7a3e', 0.55),
  mug: phys('#f7f3ec', 0.4),
  botVisor: phys('#0c0d11', 0.08, { clearcoat: 1, clearcoatRoughness: 0.03 }),
  botJoint: phys('#2a2c33', 0.35, { metalness: 0.4 }),
  amber: new THREE.MeshStandardMaterial({ color: '#ffb347', emissive: '#ffb347', emissiveIntensity: 2.2, toneMapped: false }),
};
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 24),
  sphere: new THREE.SphereGeometry(1, 32, 20),
  limb: new THREE.CapsuleGeometry(1, 1, 6, 14),
  // Smooth bean-shaped torso turned on a lathe (a better silhouette than a capsule).
  torso: (() => {
    const pts = new THREE.SplineCurve([[0, -0.34], [0.17, -0.31], [0.255, -0.2], [0.275, -0.03], [0.26, 0.12], [0.2, 0.26], [0.1, 0.33], [0, 0.345]]
      .map(([x, y]) => new THREE.Vector2(x, y))).getPoints(32);
    const g = new THREE.LatheGeometry(pts, 48); g.computeVertexNormals(); return g;
  })(),
  // Helmet visor: a curved plate cut from a sphere, slightly larger than the head, facing +z.
  visor: new THREE.SphereGeometry(1, 48, 24, Math.PI / 2 - 1.0, 2.0, Math.PI / 2 - 0.62, 1.05),
  disc: new THREE.CircleGeometry(1, 40),
  ring: new THREE.RingGeometry(0.82, 1, 48),
};
const statusMats = new Map<string, THREE.MeshStandardMaterial>();
function glow(color: string, intensity = 2) {
  const k = `${color}:${intensity}`;
  if (!statusMats.has(k)) statusMats.set(k, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, toneMapped: false }));
  return statusMats.get(k)!;
}
/** Glossy "chrome toy" body in the team colour (the SAMS bots: orange, silver, navy, sky blue, red, purple...). */
const botMats = new Map<string, THREE.MeshPhysicalMaterial>();
function botMat(color: string) {
  if (!botMats.has(color)) {
    botMats.set(color, new THREE.MeshPhysicalMaterial({ color, metalness: 0.45, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.05 }));
  }
  return botMats.get(color)!;
}

/** Status for the office: blocked reads as waiting (troubleshooting lives elsewhere, no alarm red in the room). */
const officeStatus = (s: string) => (s === 'blocked' ? 'waiting' : s);
const EYE = '#6ff3ff';

// ── neon room edge: a flat ring with a colour gradient across it, plus a soft halo ────────────────────────────────
function ringGeometry(w: number, d: number, grow: number, inset: number, a: string, b: string) {
  const ca = new THREE.Color(a); const cb = new THREE.Color(b);
  const outer: Vec2[] = [[-grow, -grow], [w + grow, -grow], [w + grow, d + grow], [-grow, d + grow]];
  const inner: Vec2[] = [[inset, inset], [w - inset, inset], [w - inset, d - inset], [inset, d - inset]];
  const pts = [...outer, ...inner];
  const pos = new Float32Array(pts.length * 3); const col = new Float32Array(pts.length * 3);
  pts.forEach(([x, z], k) => {
    pos.set([x - w / 2, 0, z - d / 2], k * 3);
    const c = ca.clone().lerp(cb, Math.min(1, Math.max(0, (x / w + z / d) / 2)));
    col.set([c.r, c.g, c.b], k * 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const idx: number[] = [];
  for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; idx.push(k, 4 + n, n, k, 4 + k, 4 + n); }
  g.setIndex(idx);
  return g;
}
const neonMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, color: new THREE.Color(1.9, 1.9, 1.9) });
const haloMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });

function NeonEdge({ room, a, b, bright }: { room: Room; a: string; b: string; bright: boolean }) {
  const line = useMemo(() => ringGeometry(room.w, room.d, 0, 0.07, a, b), [room.w, room.d, a, b]);
  const halo = useMemo(() => ringGeometry(room.w, room.d, 0.22, -0.02, a, b), [room.w, room.d, a, b]);
  useEffect(() => () => { line.dispose(); halo.dispose(); }, [line, halo]);
  return (
    <group position={[room.x0 + room.w / 2, 0.075, room.z0 + room.d / 2]}>
      <mesh geometry={line} material={neonMat} dispose={null} />
      <mesh geometry={halo} material={haloMat} position={[0, -0.01, 0]} scale={bright ? [1.004, 1, 1.004] : 1} dispose={null} />
    </group>
  );
}

// ── dark pill labels (the SAMS "Agent Lab · BLOBS Studio" look) ──────────────────────────────────────────────────
function pillTexture(text: string, sub: string, dot: string | null) {
  const H = sub ? 150 : 104; const pad = 34; const dotW = dot ? H * 0.62 : 0;
  const c = document.createElement('canvas');
  const x0 = c.getContext('2d');
  let w = 300;
  if (x0) {
    x0.font = '700 46px Inter, "Segoe UI", system-ui, sans-serif'; const tw = x0.measureText(text).width;
    x0.font = '500 30px Inter, "Segoe UI", system-ui, sans-serif'; const sw = sub ? x0.measureText(sub).width : 0;
    w = Math.ceil(Math.min(900, Math.max(tw, sw) + pad * 2 + dotW + 12));
  }
  c.width = w; c.height = H;
  const x = c.getContext('2d');
  if (x) {
    x.beginPath(); x.roundRect(4, 4, w - 8, H - 8, (H - 8) / 2);
    x.fillStyle = 'rgba(22,23,28,0.92)'; x.fill();
    x.strokeStyle = 'rgba(255,255,255,0.22)'; x.lineWidth = 3; x.stroke();
    let left = pad;
    if (dot) {
      const cx = pad + dotW / 2 - 6; const cy = H / 2;
      x.beginPath(); x.arc(cx, cy, H * 0.16, 0, Math.PI * 2); x.fillStyle = dot; x.fill();
      x.beginPath(); x.arc(cx, cy, H * 0.16 + 6, 0, Math.PI * 2); x.strokeStyle = `${dot}66`; x.lineWidth = 4; x.stroke();
      left = pad + dotW;
    }
    x.textAlign = 'left'; x.textBaseline = 'middle';
    x.font = '700 46px Inter, "Segoe UI", system-ui, sans-serif'; x.fillStyle = '#ffffff';
    x.fillText(text, left, sub ? 52 : H / 2 + 2, w - left - pad);
    if (sub) { x.font = '500 30px Inter, "Segoe UI", system-ui, sans-serif'; x.fillStyle = 'rgba(255,255,255,0.62)'; x.fillText(sub, left, 104, w - left - pad); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return { tex: t, aspect: H / w };
}

/** Every label sprite, so the ambient-occlusion pass can skip them (it would darken a box behind each label). */
const labelSprites = new Set<THREE.Sprite>();

function Pill({ text, sub = '', dot = null, position, height = 0.45, visible = true }: {
  text: string; sub?: string; dot?: string | null; position: [number, number, number]; height?: number; visible?: boolean;
}) {
  const { tex, aspect } = useMemo(() => pillTexture(text, sub, dot), [text, sub, dot]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <sprite ref={(o) => { if (o) labelSprites.add(o); }} position={position} scale={[height / aspect, height, 1]} visible={visible} renderOrder={10}>
      <spriteMaterial map={tex} transparent depthWrite={false} depthTest={false} />
    </sprite>
  );
}

// ── little helpers ──────────────────────────────────────────────────────────────────────────────────────────────
type V3 = [number, number, number];
/** Rounded boxes, cached per size: bevelled edges catch highlights, so furniture reads as a product, not a block. */
const rounded = new Map<string, RoundedBoxGeometry>();
function rbox(w: number, h: number, d: number) {
  const k = `${w.toFixed(3)}:${h.toFixed(3)}:${d.toFixed(3)}`;
  if (!rounded.has(k)) rounded.set(k, new RoundedBoxGeometry(w, h, d, 3, Math.min(0.05, Math.min(w, h, d) * 0.45)));
  return rounded.get(k)!;
}
function Box({ p, s, m, shadow = true, r }: { p: V3; s: V3; m: THREE.Material; shadow?: boolean; r?: V3 }) {
  return <mesh geometry={rbox(...s)} material={m} position={p} rotation={r} castShadow={shadow} receiveShadow dispose={null} />;
}
function Cyl({ p, r, h, m, shadow = true }: { p: V3; r: number; h: number; m: THREE.Material; shadow?: boolean }) {
  return <mesh geometry={G.cyl} material={m} position={p} scale={[r, h, r]} castShadow={shadow} receiveShadow dispose={null} />;
}

function Plant({ p, s = 1 }: { p: V3; s?: number }) {
  return (
    <group position={p} scale={s}>
      <Cyl p={[0, 0.2, 0]} r={0.18} h={0.4} m={M.pot} />
      {[[0, 0.68, 0, 0.3], [0.13, 0.86, 0.05, 0.22], [-0.11, 0.82, -0.06, 0.24], [0.02, 1.02, -0.04, 0.18]].map(([x, y, z, r], i) => (
        <mesh key={i} geometry={G.sphere} material={i % 2 ? M.leafDark : M.leaf} position={[x, y, z]} scale={[r, r * 1.25, r]} castShadow dispose={null} />
      ))}
    </group>
  );
}

// ── desk, chair, monitor: small white pieces like the SAMS office ───────────────────────────────────────────────
function DeskSet({ desk, seat, working }: { desk: Vec2; seat: Vec2; working: boolean }) {
  return (
    <group>
      <group position={[desk[0], 0.06, desk[1]]}>
        {/* sleek white table: thin top on two slab legs */}
        <Box p={[0, 0.72, 0]} s={[1.3, 0.045, 0.62]} m={M.white} />
        {[-0.6, 0.6].map((lx) => <Box key={lx} p={[lx, 0.35, 0]} s={[0.045, 0.7, 0.56]} m={M.white} />)}
        {/* monitor facing the bot: its back faces the camera, the screen lights the bot's face */}
        <Box p={[0, 1.02, 0.12]} s={[0.62, 0.38, 0.03]} m={M.dark} />
        <mesh geometry={G.box} material={glow(working ? '#8fe9ff' : '#2b3340', working ? 1.6 : 0.4)} position={[0, 1.02, 0.1]} scale={[0.56, 0.32, 0.005]} dispose={null} />
        <Box p={[0, 0.8, 0.14]} s={[0.05, 0.12, 0.05]} m={M.pale} shadow={false} />
        <Box p={[0, -0.02 + 0.77, -0.12]} s={[0.4, 0.015, 0.14]} m={M.pale} shadow={false} />
        <Cyl p={[0.48, 0.8, -0.1]} r={0.04} h={0.1} m={M.mug} shadow={false} />
      </group>
      <group position={[seat[0], 0.06, seat[1]]}>
        <Box p={[0, 0.44, 0]} s={[0.46, 0.07, 0.44]} m={M.pale} />
        <Box p={[0, 0.76, -0.22]} s={[0.44, 0.5, 0.06]} m={M.pale} r={[-0.08, 0, 0]} />
        <Cyl p={[0, 0.22, 0]} r={0.03} h={0.4} m={M.metal} shadow={false} />
        <Cyl p={[0, 0.02, 0]} r={0.22} h={0.03} m={M.metal} shadow={false} />
      </group>
    </group>
  );
}

// ── rooms ───────────────────────────────────────────────────────────────────────────────────────────────────────
function RoomView({ room, bots, missions, hovered, accent, onHover, onPick, onFly }: {
  room: Room; bots: BotPlan[]; missions: Map<string, RudyMission>; hovered: boolean; accent: string;
  onHover: (h: Hover) => void; onPick: () => void; onFly: () => void;
}) {
  const { x0, z0, w, d } = room;
  const cx = x0 + w / 2; const cz = z0 + d / 2;
  const here = bots.filter((b) => b.desk.roomId === room.id);
  const working = here.filter((b) => officeStatus(missions.get(b.missionId)?.status ?? '') === 'working').length;
  const waiting = bots.filter((b) => b.goal === 'approvals').length;
  const sub = room.kind === 'team' ? `${here.length} bots · ${working} working`
    : room.kind === 'approvals' ? (waiting ? `${waiting} waiting for a yes` : 'all clear')
      : `${bots.filter((b) => b.goal === 'lounge').length} taking a break`;
  const plate = room.kind === 'approvals' ? M.plateApprovals : room.kind === 'lounge' ? M.plateLounge : M.plate;
  const [a, b] = room.kind === 'approvals' ? ['#ffb347', '#ffe08a'] : room.kind === 'lounge' ? ['#7cf5c8', '#d6f7ff'] : [accent, '#9dfbe0'];
  const back = room.row === 'back';
  return (
    <group>
      <mesh geometry={G.box} material={plate} position={[cx, 0.03, cz]} scale={[w, 0.06, d]} receiveShadow dispose={null}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'structure', id: room.id }); }}
        onPointerOut={() => onHover(null)}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}
        onDoubleClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onFly(); }} />
      {hovered && <mesh geometry={G.box} material={glow(a, 0.25)} position={[cx, 0.065, cz]} scale={[w - 0.2, 0.002, d - 0.2]} dispose={null} />}
      <NeonEdge room={room} a={a} b={b} bright={hovered} />
      {/* label pill on the room's corner, like "SAMS HQ" / "Lounge" in the reference */}
      <Pill text={room.label} sub={sub} dot={room.kind === 'approvals' ? (waiting ? '#ffb347' : '#4be08a') : a}
        position={[x0 + Math.min(3, w * 0.24), 1.2, z0 + 0.15]} height={1.35} />
      {room.kind === 'team' && <TeamScreen x={x0 + w * 0.62} z={z0 + 0.35} accent={a} working={working} total={here.length} />}
      {room.kind === 'team' && <>
        <Plant p={[x0 + 0.45, 0.06, back ? z0 + 0.45 : z0 + d - 0.45]} s={0.9} />
        <Plant p={[x0 + w - 0.45, 0.06, back ? z0 + 0.45 : z0 + d - 0.45]} s={0.75} />
      </>}
      {room.kind === 'approvals' && <ApprovalsDressing room={room} waiting={waiting} />}
      {room.kind === 'lounge' && <LoungeDressing room={room} />}
    </group>
  );
}

/** A glowing team screen on two legs at the back of each team room (the monitor wall in the reference video):
 * a grid of tiles, one per bot, lit in the team colour when that bot is working. */
function TeamScreen({ x, z, accent, working, total }: { x: number; z: number; accent: string; working: number; total: number }) {
  const cols = 6; const n = Math.min(18, Math.max(6, total));
  const rows = Math.ceil(n / cols);
  const W = 2.6; const H = 0.5 + rows * 0.28;
  return (
    <group position={[x, 0.06, z]}>
      {[-W / 2 + 0.15, W / 2 - 0.15].map((lx) => <Box key={lx} p={[lx, 0.8, 0]} s={[0.05, 1.6, 0.05]} m={M.metal} shadow={false} />)}
      <Box p={[0, 1.6 + H / 2, 0]} s={[W, H, 0.06]} m={M.dark} />
      {Array.from({ length: n }, (_, k) => (
        <mesh key={k} geometry={G.box} material={k < working ? glow(accent, 2.2) : glow('#2b3340', 0.5)} dispose={null}
          position={[-W / 2 + 0.3 + (k % cols) * ((W - 0.6) / (cols - 1)), 1.6 + H - 0.3 - Math.floor(k / cols) * 0.28, 0.035]} scale={[0.34, 0.18, 0.005]} />
      ))}
    </group>
  );
}

function ApprovalsDressing({ room, waiting }: { room: Room; waiting: number }) {
  const { x0, z0, w, d } = room;
  const cx = x0 + w / 2;
  const back = room.row === 'back';
  const gateZ = back ? z0 + 1.5 : z0 + d - 1.5;
  const { tex } = useMemo(() => pillTexture('Approvals', waiting ? `${waiting} waiting · tap a bot to review` : 'all clear', waiting ? '#ffb347' : '#4be08a'), [waiting]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <group position={[0, 0.06, 0]}>
      {/* scanner gate: two white pillars with amber neon and a glowing floor line */}
      {[-0.8, 0.8].map((x) => <Box key={x} p={[cx + x, 1.05, gateZ]} s={[0.2, 2.1, 0.28]} m={M.white} />)}
      <Box p={[cx, 2.16, gateZ]} s={[1.8, 0.16, 0.3]} m={M.white} />
      <Box p={[cx, 2.05, gateZ + 0.16]} s={[1.4, 0.04, 0.02]} m={M.amber} shadow={false} />
      {[-0.8, 0.8].map((x) => <Box key={`l${x}`} p={[cx + x, 1.05, gateZ + 0.15]} s={[0.035, 1.7, 0.02]} m={M.amber} shadow={false} />)}
      <Box p={[cx, 0.01, gateZ + 0.6]} s={[w - 1.2, 0.006, 0.05]} m={M.amber} shadow={false} />
      <pointLight position={[cx, 1.6, gateZ + 0.8]} color="#ffb347" intensity={4} distance={5} />
      {/* the approver's kiosk: a dark screen facing the queue */}
      <group position={[x0 + 0.9, 0, gateZ + 0.2]}>
        <Box p={[0, 0.5, 0]} s={[0.7, 1.0, 0.45]} m={M.white} />
        <Box p={[0, 1.45, 0]} s={[1.36, 0.5, 0.04]} m={M.dark} />
        <mesh position={[0, 1.45, 0.025]} scale={[1.26, 1.26 * (150 / 512) * 1.4, 1]}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={tex} transparent toneMapped={false} />
        </mesh>
      </group>
      {/* queue markers */}
      {room.spots.map(([x, z], i) => <mesh key={i} geometry={G.ring} material={glow('#ffcf8a', 0.7)} position={[x, 0.008, z]} rotation={[-Math.PI / 2, 0, 0]} scale={0.26} dispose={null} />)}
    </group>
  );
}

/** Sofa facing +z (rotate for the other way). */
function Sofa({ p, yaw = 0, w = 2.2 }: { p: V3; yaw?: number; w?: number }) {
  return (
    <group position={p} rotation={[0, yaw, 0]}>
      <Box p={[0, 0.2, 0]} s={[w, 0.28, 0.85]} m={M.fabric} />
      <Box p={[0, 0.4, 0.05]} s={[w - 0.2, 0.14, 0.7]} m={M.fabric} />
      <Box p={[0, 0.64, -0.34]} s={[w, 0.54, 0.2]} m={M.fabric} />
      <Box p={[-w / 2, 0.46, 0]} s={[0.18, 0.36, 0.85]} m={M.fabric} />
      <Box p={[w / 2, 0.46, 0]} s={[0.18, 0.36, 0.85]} m={M.fabric} />
    </group>
  );
}

function LoungeDressing({ room }: { room: Room }) {
  const { x0, z0, w, d } = room;
  const cx = x0 + w / 2 + 0.4;
  // One seating nook per ~5.5 m of depth: rug, sofa, coffee table and a lamp.
  const nooks = Math.max(1, Math.floor((d - 1) / 5.5));
  const pitch = d / nooks;
  return (
    <group position={[0, 0.06, 0]}>
      {/* coffee bar along the left edge */}
      <group position={[x0 + 0.45, 0, z0 + Math.min(d / 2, 3)]}>
        <Box p={[0, 0.48, 0]} s={[0.56, 0.96, 2.2]} m={M.white} />
        <Box p={[0, 1.18, -0.55]} s={[0.34, 0.4, 0.3]} m={M.dark} />
        <mesh geometry={G.sphere} material={glow('#7cf5c8', 1.6)} position={[0.18, 1.26, -0.55]} scale={0.025} dispose={null} />
        <Cyl p={[0, 1.01, 0.3]} r={0.05} h={0.09} m={M.mug} />
        <Cyl p={[0, 1.01, 0.5]} r={0.05} h={0.09} m={M.mug} />
      </group>
      {Array.from({ length: nooks }, (_, i) => {
        const z = z0 + pitch * (i + 0.5);
        return (
          <group key={i}>
            <mesh geometry={G.disc} material={i % 2 ? M.rugTeal : M.rug} position={[cx, 0.004, z]} rotation={[-Math.PI / 2, 0, 0]} scale={[Math.min(2.4, w * 0.3), 1.6, 1]} receiveShadow dispose={null} />
            <Sofa p={[cx, 0, z - 1.2]} />
            <Cyl p={[cx, 0.36, z + 0.2]} r={0.46} h={0.04} m={M.white} />
            <Cyl p={[cx, 0.18, z + 0.2]} r={0.05} h={0.34} m={M.metal} />
            <Cyl p={[cx + 0.15, 0.43, z + 0.25]} r={0.045} h={0.1} m={M.mug} />
            <group position={[cx - 1.6, 0, z - 1.2]}>
              <Cyl p={[0, 0.75, 0]} r={0.02} h={1.5} m={M.metal} />
              <mesh geometry={G.sphere} material={glow('#fff1d6', 1.4)} position={[0, 1.55, 0]} scale={0.16} dispose={null} />
            </group>
          </group>
        );
      })}
      <Plant p={[x0 + w - 0.5, 0, z0 + 0.6]} s={1.1} />
      <Plant p={[x0 + w - 0.5, 0, z0 + d - 0.5]} s={0.9} />
    </group>
  );
}

// ── the bots ────────────────────────────────────────────────────────────────────────────────────────────────────
type Rig = { body: THREE.Group | null; head: THREE.Group | null; armL: THREE.Group | null; armR: THREE.Group | null; legL: THREE.Group | null; legR: THREE.Group | null };
const WALK = 1.5; // metres a second: an unhurried office walk
const SCR = new THREE.Vector3();

function Bot({ plan, bot, mission, selected, hovered, onHover, onPick, reduced, accent }: {
  plan: OfficePlan; bot: BotPlan; mission: RudyMission; selected: boolean; hovered: boolean;
  onHover: (h: Hover) => void; onPick: () => void; reduced: boolean; accent: string;
}) {
  const root = useRef<THREE.Group>(null);
  const rig = useRef<Rig>({ body: null, head: null, armL: null, armR: null, legL: null, legR: null });
  const status = officeStatus(mission.status);
  const color = statusColor(status);
  const nav = useRef<{ path: Vec2[]; at: { roomId: string; at: Vec2 }; linger: number; n: number }>({ path: [], at: { roomId: bot.roomId, at: bot.spot }, linger: 4, n: 0 });
  const [seated, setSeated] = useState(bot.goal === 'desk');
  // First mount: stand at the goal. Later goal changes: walk there through the corridor.
  useLayoutEffect(() => {
    const g = root.current; const N = nav.current;
    if (!g) return;
    if (g.userData.placed !== true || reduced) {
      g.position.set(bot.spot[0], 0.06, bot.spot[1]); g.rotation.y = FACING; g.userData.placed = true;
      N.at = { roomId: bot.roomId, at: bot.spot }; N.path = [];
      return;
    }
    const from = { roomId: N.at.roomId, at: [g.position.x, g.position.z] as Vec2 };
    N.path = route(plan, from, { roomId: bot.roomId, at: bot.spot });
    N.at = { roomId: bot.roomId, at: bot.spot };
  }, [bot.spot[0], bot.spot[1], bot.roomId, plan, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  const working = status === 'working';
  const eye = glow(status === 'waiting' ? '#ffc04d' : EYE, working ? 3 : 1.8);
  const body = botMat(accent);
  useFrame(({ clock }, dt) => {
    const g = root.current; const R = rig.current; const N = nav.current;
    if (!g || !R.body) return;
    const t = clock.elapsedTime + (mission.id.charCodeAt(0) % 17) * 0.37;
    // Lounge bots drift between seats every few seconds.
    if (bot.goal === 'lounge' && !N.path.length && !reduced) {
      N.linger -= dt;
      if (N.linger <= 0) {
        const lounge = plan.rooms.find((r) => r.id === 'lounge');
        if (lounge) { N.n += 1; const s = lounge.spots[(mission.id.charCodeAt(0) + N.n * 3) % lounge.spots.length]; N.path = [s]; }
        N.linger = 4 + ((mission.id.charCodeAt(1) || 3) % 5);
      }
    }
    let moving = false;
    if (N.path.length && !reduced) {
      const [tx, tz] = N.path[0];
      SCR.set(tx - g.position.x, 0, tz - g.position.z);
      const dist = SCR.length();
      if (dist < 0.05) N.path.shift();
      else {
        moving = true;
        g.position.addScaledVector(SCR, Math.min(1, (WALK * dt) / dist));
        const yaw = Math.atan2(SCR.x, SCR.z);
        g.rotation.y += Math.atan2(Math.sin(yaw - g.rotation.y), Math.cos(yaw - g.rotation.y)) * Math.min(1, dt * 10);
      }
    }
    if (!moving) g.rotation.y += Math.atan2(Math.sin(FACING - g.rotation.y), Math.cos(FACING - g.rotation.y)) * Math.min(1, dt * 5);
    const sit = !moving && !N.path.length && bot.goal === 'desk';
    if (sit !== seated) setSeated(sit);
    // Pose: sitting on the chair, walking, typing, idling, or a hand up at Approvals.
    const still = reduced ? 0 : 1;
    R.body.position.y = sit ? 0.06 : moving ? Math.abs(Math.sin(t * 9)) * 0.035 * still : Math.sin(t * 1.6) * 0.008 * still;
    const legSwing = moving ? Math.sin(t * 9) * 0.6 : 0;
    if (R.legL && R.legR) { R.legL.rotation.x = sit ? -1.45 : legSwing; R.legR.rotation.x = sit ? -1.45 : -legSwing; }
    if (R.armL && R.armR) {
      if (moving) { R.armL.rotation.set(-legSwing * 0.8, 0, 0.12); R.armR.rotation.set(legSwing * 0.8, 0, -0.12); }
      else if (sit && working) {
        R.armL.rotation.set(-1.15 + Math.sin(t * 15) * 0.1 * still, 0, 0.32); R.armR.rotation.set(-1.15 + Math.sin(t * 15 + 1.7) * 0.1 * still, 0, -0.32);
      } else if (sit) { R.armL.rotation.set(-0.55, 0, 0.18); R.armR.rotation.set(-0.55, 0, -0.18); }
      else if (bot.goal === 'approvals') {
        const up = still && (t % 6) < 1.4 ? Math.sin(((t % 6) / 1.4) * Math.PI) : 0;
        R.armL.rotation.set(0, 0, 0.12); R.armR.rotation.set(-2.6 * up, 0, -0.12 - 0.2 * up);
      } else { R.armL.rotation.set(Math.sin(t * 1.2) * 0.06 * still, 0, 0.14); R.armR.rotation.set(-0.9, 0, -0.35); } // lounge: holding a coffee
    }
    if (R.head) {
      R.head.rotation.y = sit && working ? Math.sin(t * 0.7) * 0.12 * still : !moving ? Math.sin(t * 0.45) * 0.4 * still : 0;
      R.head.rotation.x = sit && working ? 0.18 + Math.sin(t * 3) * 0.03 * still : 0;
    }
  });
  // Name pills only on hover or selection; everyone else wears a small status dot (the red dot over a SAMS bot).
  const showTag = hovered || selected;
  return (
    <group ref={root}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'unit', id: mission.id }); }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}>
      <mesh geometry={G.cyl} visible={false} position={[0, 0.7, 0]} scale={[0.4, 1.4, 0.4]} dispose={null} />
      {(selected || hovered) && <mesh geometry={G.ring} material={glow(selected ? EYE : '#ffffff', selected ? 2 : 1)} position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={0.5} dispose={null} />}
      <group ref={(o) => { rig.current.body = o; }} scale={1.18}>
        {/* legs */}
        {([['legL', -0.12], ['legR', 0.12]] as const).map(([k, x]) => (
          <group key={k} ref={(o) => { rig.current[k] = o; }} position={[x, 0.42, 0]}>
            <mesh geometry={G.limb} material={body} position={[0, -0.19, 0]} scale={[0.105, 0.17, 0.105]} castShadow dispose={null} />
            <mesh geometry={G.sphere} material={body} position={[0, -0.37, 0.04]} scale={[0.12, 0.075, 0.15]} castShadow dispose={null} />
          </group>
        ))}
        <mesh geometry={G.torso} material={body} position={[0, 0.72, 0]} castShadow dispose={null} />
        {/* arms */}
        {([['armL', -0.32], ['armR', 0.32]] as const).map(([k, x]) => (
          <group key={k} ref={(o) => { rig.current[k] = o; }} position={[x, 0.92, 0]}>
            <mesh geometry={G.limb} material={body} position={[0, -0.15, 0]} scale={[0.085, 0.12, 0.085]} castShadow dispose={null} />
            <mesh geometry={G.sphere} material={body} position={[0, -0.31, 0]} scale={0.095} dispose={null} />
            {k === 'armR' && bot.goal === 'lounge' && <Cyl p={[0, -0.4, 0.06]} r={0.045} h={0.1} m={M.mug} />}
          </group>
        ))}
        {/* head: big rounded shell, black glossy visor, two cyan eyes */}
        <group ref={(o) => { rig.current.head = o; }} position={[0, 1.3, 0]}>
          <mesh geometry={G.sphere} material={body} scale={[0.44, 0.38, 0.4]} castShadow dispose={null} />
          <mesh geometry={G.visor} material={M.botVisor} scale={[0.447, 0.386, 0.406]} dispose={null} />
          {[-0.12, 0.12].map((x) => <mesh key={x} geometry={G.sphere} material={eye} position={[x, 0.03, 0.392]} rotation={[0, x * 2.2, 0]} scale={[0.062, status === 'done' ? 0.016 : 0.078, 0.02]} dispose={null} />)}
        </group>
      </group>
      {!showTag && status !== 'done' && <mesh geometry={G.sphere} material={glow(color, 2)} position={[0, 2.12, 0]} scale={0.08} dispose={null} />}
      <Pill text={tagName(mission)} dot={color} position={[0, 2.32, 0]} height={0.42} visible={showTag} />
    </group>
  );
}

// ── the scene ───────────────────────────────────────────────────────────────────────────────────────────────────
// Glossy toy colours from the reference video, plus a few extra so teams stay apart.
const TEAM_ACCENTS = ['#ff8a1f', '#c9ced6', '#24365e', '#2ab0ec', '#e8343a', '#8b4dff', '#33c46a', '#ff5fb4'];
const accentFor = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return TEAM_ACCENTS[h % TEAM_ACCENTS.length]; };

/** Camera: three-quarter from the front-left and high, like the reference office. */
export function officeCamera(plan: OfficePlan): { position: V3; fov: number; target: V3 } {
  const span = Math.max(plan.width, plan.depth * 1.6, 12);
  const dist = span * 0.98;
  const xs = plan.rooms.flatMap((r) => [r.x0, r.x0 + r.w]); const zs = plan.rooms.flatMap((r) => [r.z0, r.z0 + r.d]);
  const cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  const cz = zs.length ? (Math.min(...zs) + Math.max(...zs)) / 2 : 0;
  return { position: [cx - dist * 0.12, dist * 0.92, cz + dist * 0.58], fov: 36, target: [cx, 0, cz + dist * 0.07] };
}

function FrameOnce({ position, target }: { position: V3; target: V3 }) {
  const { camera } = useThree();
  const done = useRef(false);
  useLayoutEffect(() => {
    if (done.current) return;
    camera.position.set(...position); camera.lookAt(...target); done.current = true;
  }, [camera, position, target]);
  return null;
}

/** Soft studio reflections for the glossy bots and white furniture (free, generated in the browser). */
function StudioEnvironment() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.55;
    return () => { scene.environment = null; env.dispose(); pmrem.dispose(); room.dispose(); };
  }, [gl, scene]);
  return null;
}

/** Post: ambient occlusion, then bloom so the neon edges, eyes and screens glow like the reference (free, three.js passes). */
function Bloom() {
  const { gl, scene, camera, size } = useThree();
  const composer = useMemo(() => {
    const c = new EffectComposer(gl);
    c.addPass(new RenderPass(scene, camera));
    // Ambient occlusion grounds bots and furniture on the floor (contact darkening), like a real render.
    const ao = new GTAOPass(scene, camera, size.width, size.height);
    ao.blendIntensity = 0.9;
    ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1, scale: 1 });
    const aoRender = ao.render.bind(ao);
    ao.render = (...args: Parameters<GTAOPass['render']>) => {
      const shown: THREE.Sprite[] = [];
      for (const sp of labelSprites) { if (!sp.parent) labelSprites.delete(sp); else if (sp.visible) { sp.visible = false; shown.push(sp); } }
      aoRender(...args);
      for (const sp of shown) sp.visible = true;
    };
    c.addPass(ao);
    c.addPass(new UnrealBloomPass(new THREE.Vector2(size.width, size.height), 0.5, 0.35, 1.35));
    c.addPass(new OutputPass());
    return c;
  }, [gl, scene, camera]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { composer.setPixelRatio(gl.getPixelRatio()); composer.setSize(size.width, size.height); }, [composer, gl, size.width, size.height]);
  useEffect(() => () => composer.dispose(), [composer]);
  useFrame((_, dt) => composer.render(dt), 1);
  return null;
}

export function OfficeScene({ missions, selectedId, onSelect, onStationSelect, hover, setHover, reduced, focus, onFocus }: {
  missions: RudyMission[]; selectedId: string | null; onSelect: (id: string) => void; onStationSelect: (id: string) => void;
  hover: Hover; setHover: (h: Hover) => void; reduced: boolean; focus: Focus; onFocus: (at: [number, number, number]) => void;
}) {
  const plan = useMemo(() => planOffice(missions), [missions]);
  const byId = useMemo(() => new Map(missions.map((m) => [m.id, m])), [missions]);
  const xs = plan.rooms.flatMap((r) => [r.x0, r.x0 + r.w]); const zs = plan.rooms.flatMap((r) => [r.z0, r.z0 + r.d]);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const cam = officeCamera(plan);
  const S = Math.max(maxX - minX, maxZ - minZ) / 2 + 4;
  // Neon breathing (Build List, local builder B060): room outlines gently pulse; still when reduced motion is on.
  useFrame(({ clock }) => { haloMat.opacity = reduced ? 0.16 : 0.16 + Math.sin(clock.elapsedTime * 1.4) * 0.06; });
  return (
    <>
      <color attach="background" args={['#111216']} />
      <fog attach="fog" args={['#111216', cam.position[1] * 1.5, cam.position[1] * 3]} />
      <StudioEnvironment />
      <Bloom />
      <hemisphereLight args={['#e6eeff', '#1a1b20', 0.55]} />
      <directionalLight position={[minX - 4, 16, maxZ + 6]} intensity={1.6} color="#ffffff" castShadow
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0012} shadow-normalBias={0.06}
        shadow-camera-left={-S} shadow-camera-right={S} shadow-camera-top={S} shadow-camera-bottom={-S} shadow-camera-near={1} shadow-camera-far={80} />
      <directionalLight position={[maxX + 6, 6, minZ - 8]} intensity={0.5} color="#9ad8ff" />
      {/* dark ground and the corridor between the two rows of rooms */}
      <mesh geometry={G.box} material={M.ground} position={[(minX + maxX) / 2, -0.05, (minZ + maxZ) / 2]} scale={[maxX - minX + 40, 0.1, maxZ - minZ + 40]} receiveShadow dispose={null} />
      <mesh geometry={G.box} material={M.corridor} position={[(minX + maxX) / 2, 0.005, 0]} scale={[maxX - minX, 0.01, 2.4]} receiveShadow dispose={null} />
      {[-1.2, 1.2].map((z) => <mesh key={z} geometry={G.box} material={glow('#3a7cff', 0.5)} position={[(minX + maxX) / 2, 0.012, z]} scale={[maxX - minX - 0.4, 0.004, 0.025]} dispose={null} />)}
      {plan.rooms.map((r) => (
        <RoomView key={r.id} room={r} bots={plan.bots} missions={byId} hovered={hover?.kind === 'structure' && hover.id === r.id}
          accent={accentFor(r.id)} onHover={setHover} onPick={() => r.kind === 'team' && onStationSelect(r.id)}
          onFly={() => onFocus([r.x0 + r.w / 2, 0, r.z0 + r.d / 2])} />
      ))}
      {plan.bots.map((b) => {
        const m = byId.get(b.missionId)!;
        return <DeskSet key={`d-${b.missionId}`} desk={b.desk.desk} seat={b.desk.seat} working={officeStatus(m.status) === 'working' && b.goal === 'desk'} />;
      })}
      {plan.bots.map((b) => (
        <Bot key={b.missionId} plan={plan} bot={b} mission={byId.get(b.missionId)!} accent={accentFor(b.missionId)}
          selected={b.missionId === selectedId} hovered={hover?.kind === 'unit' && hover.id === b.missionId}
          onHover={setHover} onPick={() => onSelect(b.missionId)} reduced={reduced} />
      ))}
      <FrameOnce position={cam.position} target={cam.target} />
      <Controls target={cam.target} focus={focus} focusDistance={9} minDistance={3} maxDistance={cam.position[1] * 2.2} reduced={reduced} />
    </>
  );
}
