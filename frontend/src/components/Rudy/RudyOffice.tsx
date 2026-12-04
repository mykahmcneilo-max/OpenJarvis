import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { RudyMission } from '../../lib/rudy-feed';
import { Controls, type Focus, type Hover } from './rudy-3d-kit';
import { FACING, planOffice, route, tagName, type BotPlan, type OfficePlan, type Room, type Vec2 } from './office-layout';
import { statusColor } from './world-layout';

// RUDY Office: the agent office from the concept (Pixel Agents / BagIdea Office) in the user's "3D soft realism" look.
// A diorama office on a walnut base: wood-floored team rooms behind low glass, a tall back wall full of window light,
// an Approvals room with a scanner gate and a queue, a Lounge. Bots are soft rounded characters with glass name tags:
// working bots type at their laptop, bots that need a yes queue at Approvals, queued bots hang out in the Lounge.

// ── shared materials and geometry (one copy for every desk and bot) ────────────────────────────────────────────────
const phys = (color: string, rough = 0.55, extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: rough, ...extra });
const M = {
  oak: phys('#b98252', 0.5, { clearcoat: 0.25, clearcoatRoughness: 0.5 }),
  walnut: phys('#5a3b28', 0.6),
  base: phys('#3b2a20', 0.75),
  wall: phys('#efe5d6', 0.85),
  trim: phys('#2b2420', 0.5),
  glass: new THREE.MeshPhysicalMaterial({ color: '#e8f3f7', roughness: 0.08, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
  concrete: phys('#d9cfc2', 0.9),
  tile: phys('#ece6dc', 0.7),
  rug: phys('#b5623f', 0.95),
  rugTeal: phys('#3f6f6a', 0.95),
  sofa: phys('#d29b48', 0.85, { sheen: 1, sheenColor: new THREE.Color('#ffe1ad') }),
  chair: phys('#3d4756', 0.8, { sheen: 0.6, sheenColor: new THREE.Color('#9fb1c9') }),
  metal: phys('#2e2c2b', 0.35, { metalness: 0.6 }),
  laptop: phys('#b8bcc2', 0.3, { metalness: 0.7 }),
  key: phys('#2a2c30', 0.6),
  pot: phys('#c9744a', 0.7),
  leaf: phys('#5e8f4c', 0.6),
  leafDark: phys('#3f6d3a', 0.6),
  book: ['#c45a3c', '#e0b04a', '#4a7f8c', '#7a5b8f', '#e9dccb'].map((c) => phys(c, 0.8)),
  botBody: phys('#f4efe7', 0.32, { clearcoat: 0.8, clearcoatRoughness: 0.25 }),
  botVisor: phys('#1b2230', 0.12, { clearcoat: 1, clearcoatRoughness: 0.05 }),
  botJoint: phys('#cfc6b8', 0.5),
  mug: phys('#f7f3ec', 0.4),
  amber: new THREE.MeshStandardMaterial({ color: '#ffb347', emissive: '#ffb347', emissiveIntensity: 2.2 }),
  bulb: new THREE.MeshStandardMaterial({ color: '#fff1d6', emissive: '#ffd9a0', emissiveIntensity: 3 }),
};
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 20),
  sphere: new THREE.SphereGeometry(1, 24, 16),
  limb: new THREE.CapsuleGeometry(1, 1, 6, 12),
  torso: new THREE.CapsuleGeometry(0.21, 0.26, 8, 18),
  disc: new THREE.CircleGeometry(1, 40),
  cone: new THREE.ConeGeometry(1, 1, 7),
};
const statusMats = new Map<string, THREE.MeshStandardMaterial>();
function glow(color: string, intensity = 2) {
  const k = `${color}:${intensity}`;
  if (!statusMats.has(k)) statusMats.set(k, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, toneMapped: false }));
  return statusMats.get(k)!;
}

/** Status for the office: blocked reads as waiting (troubleshooting lives elsewhere, no alarm red in the room). */
const officeStatus = (s: string) => (s === 'blocked' ? 'waiting' : s);

// ── canvas textures: wood planks and frosted-glass tags ───────────────────────────────────────────────────────────
let plankImage: HTMLCanvasElement | null = null;
function plankCanvas() {
  if (plankImage) return plankImage;
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const x = c.getContext('2d');
  if (x) {
    const rows = 8; const h = 512 / rows;
    for (let r = 0; r < rows; r++) {
      let off = (r * 137) % 512 - 512;
      while (off < 512) {
        const len = 180 + ((r * 53 + off) & 127);
        const tone = 150 + (((r * 31 + off * 7) >>> 0) % 40);
        x.fillStyle = `rgb(${tone + 40},${tone - 8},${tone - 62})`;
        x.fillRect(off, r * h, len, h);
        x.globalAlpha = 0.18;
        for (let g = 0; g < 6; g++) { x.fillStyle = '#5a3520'; x.fillRect(off, r * h + 4 + g * 10 + ((g * 7) % 5), len, 1); }
        x.globalAlpha = 1;
        x.fillStyle = 'rgba(40,22,12,0.55)'; x.fillRect(off + len - 2, r * h, 2, h);
        off += len;
      }
      x.fillStyle = 'rgba(40,22,12,0.6)'; x.fillRect(0, r * h, 512, 2);
    }
  }
  plankImage = c;
  return c;
}
function woodTexture(w: number, d: number) {
  const t = new THREE.CanvasTexture(plankCanvas());
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  t.repeat.set(w / 4, d / 4);
  return t;
}

function tagTexture(text: string, sub: string, dot: string | null) {
  const c = document.createElement('canvas'); c.width = 512; c.height = sub ? 160 : 112;
  const x = c.getContext('2d');
  if (x) {
    const H = c.height - 16;
    x.beginPath(); x.roundRect(8, 8, 496, H, H / 2);
    const f = x.createLinearGradient(0, 8, 0, 8 + H);
    f.addColorStop(0, 'rgba(255,255,255,0.55)'); f.addColorStop(0.55, 'rgba(255,246,236,0.32)'); f.addColorStop(1, 'rgba(60,44,36,0.42)');
    x.fillStyle = f; x.fill();
    x.strokeStyle = 'rgba(255,255,255,0.85)'; x.lineWidth = 3; x.stroke();
    let left = 256;
    x.font = '700 46px system-ui, sans-serif'; x.textAlign = 'center';
    const tw = Math.min(400, x.measureText(text).width);
    if (dot) {
      left = 256 + 22;
      x.beginPath(); x.arc(256 - tw / 2 - 10, 8 + (sub ? 46 : H / 2), 13, 0, Math.PI * 2); x.fillStyle = dot; x.fill();
      x.strokeStyle = 'rgba(255,255,255,0.9)'; x.lineWidth = 3; x.stroke();
    }
    x.shadowColor = 'rgba(40,24,16,0.55)'; x.shadowBlur = 6;
    x.fillStyle = '#2a1d16'; x.fillText(text, left, sub ? 64 : H / 2 + 24, 400);
    if (sub) { x.font = '500 32px system-ui, sans-serif'; x.fillStyle = 'rgba(42,29,22,0.82)'; x.fillText(sub, 256, 118, 460); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function GlassTag({ text, sub = '', dot = null, position, width = 1.5, visible = true }: {
  text: string; sub?: string; dot?: string | null; position: [number, number, number]; width?: number; visible?: boolean;
}) {
  const tex = useMemo(() => tagTexture(text, sub, dot), [text, sub, dot]);
  useEffect(() => () => tex.dispose(), [tex]);
  const aspect = sub ? 160 / 512 : 112 / 512;
  return (
    <sprite position={position} scale={[width, width * aspect, 1]} visible={visible} renderOrder={10}>
      <spriteMaterial map={tex} transparent depthWrite={false} depthTest={false} />
    </sprite>
  );
}

// ── little helpers ──────────────────────────────────────────────────────────────────────────────────────────────
type V3 = [number, number, number];
function Box({ p, s, m, shadow = true, r }: { p: V3; s: V3; m: THREE.Material; shadow?: boolean; r?: V3 }) {
  return <mesh geometry={G.box} material={m} position={p} scale={s} rotation={r} castShadow={shadow} receiveShadow dispose={null} />;
}
function Cyl({ p, r, h, m, shadow = true }: { p: V3; r: number; h: number; m: THREE.Material; shadow?: boolean }) {
  return <mesh geometry={G.cyl} material={m} position={p} scale={[r, h, r]} castShadow={shadow} receiveShadow dispose={null} />;
}

function Plant({ p, s = 1 }: { p: V3; s?: number }) {
  return (
    <group position={p} scale={s}>
      <Cyl p={[0, 0.22, 0]} r={0.2} h={0.44} m={M.pot} />
      {[[0, 0.75, 0, 0.32], [0.14, 0.95, 0.05, 0.24], [-0.12, 0.9, -0.06, 0.26], [0.02, 1.12, -0.04, 0.2]].map(([x, y, z, r], i) => (
        <mesh key={i} geometry={G.sphere} material={i % 2 ? M.leafDark : M.leaf} position={[x, y, z]} scale={[r, r * 1.25, r]} castShadow dispose={null} />
      ))}
    </group>
  );
}

function Shelf({ p, w = 1.8 }: { p: V3; w?: number }) {
  const books: ReactElement[] = [];
  for (let row = 0; row < 3; row++) {
    let x = -w / 2 + 0.1; let i = row * 7;
    while (x < w / 2 - 0.15) {
      const bw = 0.06 + ((i * 13) % 5) * 0.012; const bh = 0.24 + ((i * 7) % 4) * 0.025;
      books.push(<Box key={`${row}-${i}`} p={[x + bw / 2, 0.12 + row * 0.42 + bh / 2, 0]} s={[bw, bh, 0.22]} m={M.book[i % M.book.length]} shadow={false} />);
      x += bw + 0.012; i++;
    }
  }
  return (
    <group position={p}>
      <Box p={[0, 0.7, -0.05]} s={[w, 1.4, 0.05]} m={M.walnut} />
      {[0, 1, 2, 3].map((k) => <Box key={k} p={[0, 0.08 + k * 0.42, 0.08]} s={[w, 0.04, 0.32]} m={M.walnut} />)}
      <Box p={[-w / 2, 0.7, 0.08]} s={[0.04, 1.4, 0.32]} m={M.walnut} />
      <Box p={[w / 2, 0.7, 0.08]} s={[0.04, 1.4, 0.32]} m={M.walnut} />
      {books}
    </group>
  );
}

/** Ceiling light: the ceiling is cut away (dollhouse view), so only its warm pool of light shows. */
function Pendant({ p, intensity }: { p: V3; intensity: number }) {
  return <pointLight position={p} color="#ffcf91" intensity={intensity} distance={7.5} decay={1.6} />;
}

// ── desk, chair, laptop ─────────────────────────────────────────────────────────────────────────────────────────
function DeskSet({ desk, seat, status, working }: { desk: Vec2; seat: Vec2; status: string; working: boolean }) {
  const lid = glow(statusColor(status), working ? 2.4 : 0.9);
  return (
    <group>
      <group position={[desk[0], 0, desk[1]]}>
        <Box p={[0, 0.74, 0]} s={[1.5, 0.05, 0.72]} m={M.oak} />
        <Box p={[-0.71, 0.36, 0]} s={[0.05, 0.72, 0.66]} m={M.walnut} />
        <Box p={[0.71, 0.36, 0]} s={[0.05, 0.72, 0.66]} m={M.walnut} />
        <Box p={[0, 0.48, 0.3]} s={[1.38, 0.42, 0.03]} m={M.walnut} />
        {/* laptop opened toward the bot: its lid back faces the camera and glows in the bot's status colour */}
        <Box p={[0, 0.775, -0.06]} s={[0.4, 0.018, 0.27]} m={M.laptop} />
        <group position={[0, 0.78, 0.07]} rotation={[-0.32, 0, 0]}>
          <Box p={[0, 0.13, 0]} s={[0.4, 0.26, 0.014]} m={M.laptop} />
          <mesh geometry={G.disc} material={lid} position={[0, 0.13, 0.009]} scale={0.045} dispose={null} />
          <mesh geometry={G.box} material={glow(working ? '#cfe9ff' : '#3a4352', working ? 1.4 : 0.3)} position={[0, 0.13, -0.008]} scale={[0.36, 0.22, 0.002]} dispose={null} />
        </group>
        <Cyl p={[0.52, 0.81, -0.12]} r={0.045} h={0.11} m={M.mug} />
{working && <pointLight position={[0, 1.05, -0.2]} color="#cfe9ff" intensity={1.5} distance={1.6} />}
        <Box p={[-0.45, 0.79, 0.05]} s={[0.22, 0.04, 0.3]} m={M.book[(Math.round(desk[0] * 7) & 3)]} />
      </group>
      <group position={[seat[0], 0, seat[1]]}>
        <Box p={[0, 0.46, 0]} s={[0.48, 0.08, 0.46]} m={M.chair} />
        <Box p={[0, 0.8, -0.24]} s={[0.46, 0.56, 0.07]} m={M.chair} r={[-0.08, 0, 0]} />
        <Cyl p={[0, 0.23, 0]} r={0.03} h={0.4} m={M.metal} />
        <Cyl p={[0, 0.03, 0]} r={0.26} h={0.04} m={M.metal} />
      </group>
    </group>
  );
}

// ── rooms ───────────────────────────────────────────────────────────────────────────────────────────────────────
const WALL_H = 3.4;
/** One warm pendant per ~4 m of room width, so big rooms stay cosy instead of dim. */
function pendants(room: Room): V3[] {
  const n = Math.max(1, Math.round(room.w / 4.5)); const m = Math.max(1, Math.round(room.d / 5.5));
  const out: V3[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) out.push([room.x0 + ((i + 0.5) * room.w) / n, 2.9, room.z0 + ((j + 0.5) * room.d) / m]);
  return out;
}
const GLASS_H = 1.15;

function GlassWall({ a, b }: { a: Vec2; b: Vec2 }) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
  const mid: V3 = [(a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2];
  return (
    <group position={mid} rotation={[0, yaw, 0]}>
      <mesh geometry={G.box} material={M.glass} position={[0, GLASS_H / 2 + 0.06, 0]} scale={[0.03, GLASS_H, len]} dispose={null} />
      <Box p={[0, GLASS_H + 0.08, 0]} s={[0.07, 0.05, len]} m={M.trim} shadow={false} />
      <Box p={[0, 0.04, 0]} s={[0.08, 0.08, len]} m={M.trim} shadow={false} />
    </group>
  );
}

function RoomView({ room, bots, missions, hovered, onHover, onPick, onFly, night }: {
  room: Room; bots: BotPlan[]; missions: Map<string, RudyMission>; hovered: boolean;
  onHover: (h: Hover) => void; onPick: () => void; onFly: () => void; night: boolean;
}) {
  const { x0, z0, w, d } = room;
  const cx = x0 + w / 2; const cz = z0 + d / 2;
  const floorMat = useMemo(() => {
    if (room.kind === 'team') return new THREE.MeshPhysicalMaterial({ map: woodTexture(w, d), roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.4 });
    return room.kind === 'approvals' ? M.tile : M.concrete;
  }, [room.kind, w, d]);
  useEffect(() => () => { if (room.kind === 'team') { (floorMat as THREE.MeshPhysicalMaterial).map?.dispose(); floorMat.dispose(); } }, [floorMat, room.kind]);
  const here = bots.filter((b) => b.desk.roomId === room.id);
  const working = here.filter((b) => officeStatus(missions.get(b.missionId)?.status ?? '') === 'working').length;
  const sub = room.kind === 'team' ? `${here.length} bots · ${working} working`
    : room.kind === 'approvals' ? `${bots.filter((b) => b.goal === 'approvals').length} waiting for a yes`
      : `${bots.filter((b) => b.goal === 'lounge').length} taking a break`;
  const back = room.row === 'back';
  const backZ = back ? z0 : z0 + d;
  return (
    <group>
      <mesh geometry={G.box} material={floorMat} position={[cx, 0.01, cz]} scale={[w, 0.02, d]} receiveShadow dispose={null}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'structure', id: room.id }); }}
        onPointerOut={() => onHover(null)}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}
        onDoubleClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onFly(); }} />
      {hovered && <mesh geometry={G.box} material={glow('#ffd9a0', 0.6)} position={[cx, 0.025, cz]} scale={[w - 0.1, 0.005, d - 0.1]} dispose={null} />}
      {/* side partitions; the back row's back is the tall window wall, the front row gets a low glass back */}
      <GlassWall a={[x0, z0]} b={[x0, z0 + d]} />
      <GlassWall a={[x0 + w, z0]} b={[x0 + w, z0 + d]} />
      {!back && <GlassWall a={[x0, z0 + d]} b={[x0 + w, z0 + d]} />}
      <GlassTag text={room.label} sub={sub} position={[cx, back ? 2.9 : 2.1, backZ + (back ? 0.4 : -0.3)]} width={Math.min(5.2, Math.max(3.2, w * 0.5))} />
      {pendants(room).map((p, i) => <Pendant key={i} p={p} intensity={night ? 11 : 5} />)}
      {room.kind === 'team' && <>
        {back && <Shelf p={[x0 + w - 1.3, 0, z0 + 0.25]} w={1.7} />}
        <Plant p={[x0 + 0.45, 0, back ? z0 + 0.45 : z0 + d - 0.45]} />
        <Plant p={[x0 + w - 0.45, 0, back ? z0 + d - 0.5 : z0 + d - 0.45]} s={0.8} />
      </>}
      {room.kind === 'approvals' && <ApprovalsDressing room={room} waiting={bots.filter((b) => b.goal === 'approvals').length} />}
      {room.kind === 'lounge' && <LoungeDressing room={room} night={night} />}
    </group>
  );
}

function ApprovalsDressing({ room, waiting }: { room: Room; waiting: number }) {
  const { x0, z0, w, d } = room;
  const cx = x0 + w / 2;
  const back = room.row === 'back';
  const gateZ = back ? z0 + 1.5 : z0 + d - 1.5;
  const screenTex = useMemo(() => tagTexture('APPROVALS', waiting ? `${waiting} waiting · tap a bot to review` : 'all clear', waiting ? '#ffb347' : '#4be08a'), [waiting]);
  useEffect(() => () => screenTex.dispose(), [screenTex]);
  return (
    <group>
      {/* scanner gate (BagIdea "Security Center"): two pillars, an amber light bar and a glowing floor line */}
      {[-0.8, 0.8].map((x) => <Box key={x} p={[cx + x, 1.1, gateZ]} s={[0.22, 2.2, 0.3]} m={M.trim} />)}
      <Box p={[cx, 2.25, gateZ]} s={[1.84, 0.18, 0.32]} m={M.trim} />
      <Box p={[cx, 2.14, gateZ + 0.17]} s={[1.5, 0.05, 0.02]} m={M.amber} shadow={false} />
      {[-0.8, 0.8].map((x) => <Box key={`l${x}`} p={[cx + x, 1.1, gateZ + 0.16]} s={[0.04, 1.8, 0.02]} m={M.amber} shadow={false} />)}
      <Box p={[cx, 0.025, gateZ + 0.6]} s={[w - 1.2, 0.01, 0.06]} m={M.amber} shadow={false} />
      <pointLight position={[cx, 1.6, gateZ + 0.8]} color="#ffb347" intensity={6} distance={6} />
      {/* the approver's kiosk: a big screen facing the queue and the camera */}
      <group position={[x0 + 0.9, 0, gateZ + 0.2]}>
        <Box p={[0, 0.55, 0]} s={[0.9, 1.1, 0.5]} m={M.walnut} />
        <mesh position={[0, 1.55, 0]} scale={[1.3, 0.41, 1]}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={screenTex} transparent toneMapped={false} />
        </mesh>
      </group>
      {/* queue markers */}
      {room.spots.map(([x, z], i) => <mesh key={i} geometry={G.disc} material={glow('#ffcf8a', 0.35)} position={[x, 0.025, z]} rotation={[-Math.PI / 2, 0, 0]} scale={0.24} dispose={null} />)}
      <Plant p={[x0 + w - 0.5, 0, back ? z0 + 0.5 : z0 + d - 0.5]} s={0.9} />
    </group>
  );
}

/** Sofa facing +z (rotate for the other way). */
function Sofa({ p, yaw = 0, w = 2.4 }: { p: V3; yaw?: number; w?: number }) {
  return (
    <group position={p} rotation={[0, yaw, 0]}>
      <Box p={[0, 0.22, 0]} s={[w, 0.3, 0.9]} m={M.sofa} />
      <Box p={[0, 0.44, 0.05]} s={[w - 0.2, 0.16, 0.75]} m={M.sofa} />
      <Box p={[0, 0.7, -0.36]} s={[w, 0.6, 0.22]} m={M.sofa} />
      <Box p={[-w / 2, 0.5, 0]} s={[0.2, 0.4, 0.9]} m={M.sofa} />
      <Box p={[w / 2, 0.5, 0]} s={[0.2, 0.4, 0.9]} m={M.sofa} />
    </group>
  );
}

function LoungeDressing({ room, night }: { room: Room; night: boolean }) {
  const { x0, z0, w, d } = room;
  const cx = x0 + w / 2 + 0.4;
  // One cosy seating nook per ~5.5 m of depth: sofa, rug, coffee table, armchair and a lamp; nooks alternate side.
  const nooks = Math.max(1, Math.floor((d - 1) / 5.5));
  const pitch = d / nooks;
  return (
    <group>
      {/* coffee bar along the left wall */}
      <group position={[x0 + 0.45, 0, z0 + Math.min(d / 2, 3)]}>
        <Box p={[0, 0.48, 0]} s={[0.6, 0.96, 2.4]} m={M.walnut} />
        <Box p={[0, 0.98, 0]} s={[0.66, 0.04, 2.5]} m={M.oak} />
        <Box p={[0, 1.2, -0.6]} s={[0.36, 0.4, 0.3]} m={M.metal} />
        <mesh geometry={G.sphere} material={glow('#ff8a3c', 1.6)} position={[0.19, 1.28, -0.6]} scale={0.025} dispose={null} />
        <Cyl p={[0, 1.04, 0.3]} r={0.05} h={0.09} m={M.mug} />
        <Cyl p={[0, 1.04, 0.5]} r={0.05} h={0.09} m={M.mug} />
      </group>
      {Array.from({ length: nooks }, (_, i) => {
        const z = z0 + pitch * (i + 0.5);
        const flip = i % 2 ? -1 : 1;
        return (
          <group key={i}>
            <mesh geometry={G.disc} material={i % 2 ? M.rugTeal : M.rug} position={[cx, 0.025, z]} rotation={[-Math.PI / 2, 0, 0]} scale={[Math.min(2.6, w * 0.32), 1.7, 1]} receiveShadow dispose={null} />
            <Sofa p={[cx, 0, z - 1.25]} />
            <group position={[cx + flip * 1.9, 0, z + 0.3]} rotation={[0, -flip * Math.PI / 2, 0]}>
              <Box p={[0, 0.22, 0]} s={[0.9, 0.3, 0.85]} m={i % 2 ? M.sofa : M.chair} />
              <Box p={[0, 0.62, -0.36]} s={[0.9, 0.55, 0.18]} m={i % 2 ? M.sofa : M.chair} />
            </group>
            <Cyl p={[cx, 0.38, z + 0.2]} r={0.5} h={0.05} m={M.oak} />
            <Cyl p={[cx, 0.19, z + 0.2]} r={0.06} h={0.36} m={M.metal} />
            <Cyl p={[cx + 0.15, 0.45, z + 0.25]} r={0.045} h={0.1} m={M.mug} />
            <group position={[cx - flip * 1.7, 0, z - 1.3]}>
              <Cyl p={[0, 0.8, 0]} r={0.02} h={1.6} m={M.metal} />
              <mesh geometry={G.cone} material={M.sofa} position={[0, 1.65, 0]} scale={[0.28, 0.3, 0.28]} dispose={null} />
              <pointLight position={[0, 1.45, 0]} color="#ffbf73" intensity={night ? 6 : 3} distance={5} />
            </group>
          </group>
        );
      })}
      {d > 8 && <group position={[x0 + w - 0.3, 0, z0 + d / 2]} rotation={[0, -Math.PI / 2, 0]}><Shelf p={[0, 0, 0]} w={2.2} /></group>}
      <Plant p={[x0 + w - 0.5, 0, z0 + 0.6]} s={1.2} />
      <Plant p={[x0 + 0.5, 0, z0 + d - 0.5]} s={1.1} />
      <Plant p={[x0 + w - 0.5, 0, z0 + d - 0.5]} s={0.9} />
    </group>
  );
}

/** Tall back wall with big windows; the light outside follows the local clock (day, golden hour, night). */
function BackWall({ x0, x1, z, hour }: { x0: number; x1: number; z: number; hour: number }) {
  const w = x1 - x0;
  const sky = hour >= 7 && hour < 17 ? '#cfe6f5' : hour >= 17 && hour < 20 ? '#ffb27a' : hour >= 5 && hour < 7 ? '#f4c6a0' : '#24304f';
  const skyMat = useMemo(() => new THREE.MeshBasicMaterial({ color: sky, toneMapped: false }), [sky]);
  useEffect(() => () => skyMat.dispose(), [skyMat]);
  const panes: number[] = [];
  for (let x = x0 + 1.2; x < x1 - 1.6; x += 2.4) panes.push(x + 1);
  return (
    <group>
      <Box p={[x0 + w / 2, WALL_H / 2, z - 0.15]} s={[w + 0.6, WALL_H, 0.3]} m={M.wall} />
      <Box p={[x0 + w / 2, 0.08, z - 0.005]} s={[w, 0.16, 0.02]} m={M.walnut} shadow={false} />
      {panes.map((x) => (
        <group key={x} position={[x, 1.85, z + 0.005]}>
          <mesh material={skyMat} scale={[1.9, 1.9, 1]} dispose={null}><planeGeometry args={[1, 1]} /></mesh>
          <Box p={[0, 0, 0.02]} s={[0.05, 1.9, 0.04]} m={M.trim} shadow={false} />
          <Box p={[0, 0, 0.02]} s={[1.9, 0.05, 0.04]} m={M.trim} shadow={false} />
          <Box p={[0, -1, 0.05]} s={[2.05, 0.06, 0.14]} m={M.walnut} shadow={false} />
        </group>
      ))}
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
      g.position.set(bot.spot[0], 0, bot.spot[1]); g.rotation.y = FACING; g.userData.placed = true;
      N.at = { roomId: bot.roomId, at: bot.spot }; N.path = [];
      return;
    }
    const from = { roomId: N.at.roomId, at: [g.position.x, g.position.z] as Vec2 };
    N.path = route(plan, from, { roomId: bot.roomId, at: bot.spot });
    N.at = { roomId: bot.roomId, at: bot.spot };
  }, [bot.spot[0], bot.spot[1], bot.roomId, plan, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  const eye = glow(color, status === 'working' ? 3 : 1.8);
  const working = status === 'working';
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
  const showTag = hovered || selected || status !== 'done';
  return (
    <group ref={root}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'unit', id: mission.id }); }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}>
      <mesh geometry={G.cyl} visible={false} position={[0, 0.7, 0]} scale={[0.4, 1.4, 0.4]} dispose={null} />
      {(selected || hovered) && <mesh geometry={G.disc} material={glow(selected ? '#ffd27a' : '#ffffff', selected ? 1.6 : 0.8)} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={0.5} dispose={null} />}
      <group ref={(o) => { rig.current.body = o; }}>
        {/* legs */}
        {([['legL', -0.1], ['legR', 0.1]] as const).map(([k, x]) => (
          <group key={k} ref={(o) => { rig.current[k] = o; }} position={[x, 0.42, 0]}>
            <mesh geometry={G.limb} material={M.botJoint} position={[0, -0.2, 0]} scale={[0.08, 0.2, 0.08]} castShadow dispose={null} />
            <mesh geometry={G.sphere} material={M.botBody} position={[0, -0.38, 0.04]} scale={[0.09, 0.06, 0.13]} castShadow dispose={null} />
          </group>
        ))}
        {/* torso with a status light on the chest and a team-colour belt */}
        <mesh geometry={G.torso} material={M.botBody} position={[0, 0.72, 0]} castShadow dispose={null} />
        <mesh geometry={G.cyl} material={glow(accent, 0.35)} position={[0, 0.5, 0]} scale={[0.215, 0.05, 0.215]} dispose={null} />
        <mesh geometry={G.sphere} material={eye} position={[0, 0.8, 0.2]} scale={0.035} dispose={null} />
        {/* arms */}
        {([['armL', -0.27, 1], ['armR', 0.27, -1]] as const).map(([k, x]) => (
          <group key={k} ref={(o) => { rig.current[k] = o; }} position={[x, 0.92, 0]}>
            <mesh geometry={G.limb} material={M.botBody} position={[0, -0.17, 0]} scale={[0.065, 0.14, 0.065]} castShadow dispose={null} />
            <mesh geometry={G.sphere} material={M.botJoint} position={[0, -0.34, 0]} scale={0.07} dispose={null} />
            {k === 'armR' && bot.goal === 'lounge' && <Cyl p={[0, -0.4, 0.06]} r={0.045} h={0.1} m={M.mug} />}
          </group>
        ))}
        {/* head: rounded shell, glossy visor, two glowing eyes, antenna */}
        <group ref={(o) => { rig.current.head = o; }} position={[0, 1.2, 0]}>
          <mesh geometry={G.sphere} material={M.botBody} scale={[0.34, 0.29, 0.31]} castShadow dispose={null} />
          <mesh geometry={G.sphere} material={M.botVisor} position={[0, -0.01, 0.13]} scale={[0.27, 0.17, 0.19]} dispose={null} />
          {[-0.09, 0.09].map((x) => <mesh key={x} geometry={G.sphere} material={eye} position={[x, 0.0, 0.305]} scale={[0.045, status === 'done' ? 0.014 : 0.055, 0.02]} dispose={null} />)}
          {[-0.2, 0.2].map((x) => <mesh key={`c${x}`} geometry={G.sphere} material={glow('#ff9c8a', 0.25)} position={[x, -0.1, 0.24]} scale={[0.04, 0.025, 0.01]} dispose={null} />)}
          <Cyl p={[0, 0.33, 0]} r={0.012} h={0.12} m={M.trim} shadow={false} />
          <mesh geometry={G.sphere} material={glow(accent, 1.4)} position={[0, 0.41, 0]} scale={0.05} dispose={null} />
        </group>
      </group>
      <GlassTag text={tagName(mission)} dot={color} position={[0, 1.98, 0]} width={1.15} visible={showTag} />
    </group>
  );
}

// ── the scene ───────────────────────────────────────────────────────────────────────────────────────────────────
const TEAM_ACCENTS = ['#e07a5f', '#3d8bd1', '#81b29a', '#f2cc8f', '#9b72cf', '#e56b9f', '#4fb6c2', '#c9a227'];
const accentFor = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return TEAM_ACCENTS[h % TEAM_ACCENTS.length]; };

/** Camera that frames the whole office from the front, three-quarter high, like a dollhouse. */
export function officeCamera(plan: OfficePlan): { position: V3; fov: number } {
  const span = Math.max(plan.width, plan.depth * 1.7, 12);
  const dist = span * 1.05;
  return { position: [0, dist * 0.78, dist * 0.82], fov: 34 };
}

function FrameOnce({ position }: { position: V3 }) {
  const { camera } = useThree();
  const done = useRef(false);
  useLayoutEffect(() => {
    if (done.current) return;
    camera.position.set(...position); camera.lookAt(0, 0, 0); done.current = true;
  }, [camera, position]);
  return null;
}

export function OfficeScene({ missions, selectedId, onSelect, onStationSelect, hover, setHover, reduced, focus, onFocus }: {
  missions: RudyMission[]; selectedId: string | null; onSelect: (id: string) => void; onStationSelect: (id: string) => void;
  hover: Hover; setHover: (h: Hover) => void; reduced: boolean; focus: Focus; onFocus: (at: [number, number, number]) => void;
}) {
  const plan = useMemo(() => planOffice(missions), [missions]);
  const byId = useMemo(() => new Map(missions.map((m) => [m.id, m])), [missions]);
  const hour = new Date().getHours();
  const night = hour < 6 || hour >= 19;
  const xs = plan.rooms.flatMap((r) => [r.x0, r.x0 + r.w]); const zs = plan.rooms.flatMap((r) => [r.z0, r.z0 + r.d]);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const cam = officeCamera(plan);
  const S = Math.max(maxX - minX, maxZ - minZ) / 2 + 4;
  return (
    <>
      <color attach="background" args={[night ? '#16110f' : '#2a201b']} />
      <fog attach="fog" args={[night ? '#16110f' : '#2a201b', cam.position[2] * 1.6, cam.position[2] * 3.2]} />
      <hemisphereLight args={['#fff0dc', '#4a3427', night ? 0.75 : 0.85]} />
      <ambientLight color="#ffdcb8" intensity={night ? 0.25 : 0.15} />
      {/* window light from the back wall: warm key with soft shadows falling toward the camera */}
      <directionalLight position={[minX - 2, 14, minZ - 10]} intensity={night ? 0.5 : 2.4} color={night ? '#9fb4ff' : '#ffd6a6'} castShadow
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0012} shadow-normalBias={0.06}
        shadow-camera-left={-S} shadow-camera-right={S} shadow-camera-top={S} shadow-camera-bottom={-S} shadow-camera-near={1} shadow-camera-far={80} />
      <directionalLight position={[maxX + 6, 8, maxZ + 12]} intensity={night ? 0.25 : 0.45} color="#bcd3ff" />
      {/* diorama base and corridor */}
      <Box p={[(minX + maxX) / 2, -0.3, (minZ + maxZ) / 2]} s={[maxX - minX + 1.6, 0.6, maxZ - minZ + 1.6]} m={M.base} />
      <Box p={[(minX + maxX) / 2, -0.005, (minZ + maxZ) / 2]} s={[maxX - minX + 0.6, 0.01, maxZ - minZ + 0.6]} m={M.concrete} shadow={false} />
      <mesh geometry={G.box} material={M.rugTeal} position={[(minX + maxX) / 2, 0.012, 0]} scale={[maxX - minX - 1.2, 0.01, 1.1]} receiveShadow dispose={null} />
      <BackWall x0={minX - 0.3} x1={maxX + 0.3} z={minZ} hour={hour} />
      <Plant p={[minX - 0.2, 0, 0]} s={1.3} />
      <Plant p={[maxX + 0.2, 0, 0]} s={1.3} />
      {plan.rooms.map((r) => (
        <RoomView key={r.id} room={r} bots={plan.bots} missions={byId} hovered={hover?.kind === 'structure' && hover.id === r.id} night={night}
          onHover={setHover} onPick={() => r.kind === 'team' && onStationSelect(r.id)} onFly={() => onFocus([r.x0 + r.w / 2, 0, r.z0 + r.d / 2])} />
      ))}
      {plan.bots.map((b) => {
        const m = byId.get(b.missionId)!;
        return <DeskSet key={`d-${b.missionId}`} desk={b.desk.desk} seat={b.desk.seat} status={officeStatus(m.status)} working={officeStatus(m.status) === 'working' && b.goal === 'desk'} />;
      })}
      {plan.bots.map((b) => (
        <Bot key={b.missionId} plan={plan} bot={b} mission={byId.get(b.missionId)!} accent={accentFor(byId.get(b.missionId)!.department || 'hq')}
          selected={b.missionId === selectedId} hovered={hover?.kind === 'unit' && hover.id === b.missionId}
          onHover={setHover} onPick={() => onSelect(b.missionId)} reduced={reduced} />
      ))}
      <FrameOnce position={cam.position} />
      <Controls focus={focus} focusDistance={9} minDistance={3} maxDistance={cam.position[2] * 2.2} reduced={reduced} />
    </>
  );
}
