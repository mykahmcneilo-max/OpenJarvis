import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useLoader, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RudyGlbAgent, type AgentClip } from './RudyGlbAgent';
const SOLDIER_SCALE = 1.3;
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { HorizontalTiltShiftShader } from 'three/examples/jsm/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/examples/jsm/shaders/VerticalTiltShiftShader.js';
import { VignetteShader } from 'three/examples/jsm/shaders/VignetteShader.js';
import type { RudyMission } from '../../lib/rudy-feed';
import { Controls, skyFor, type Focus, type Hover } from './rudy-3d-kit';
import { dioramaSky, emoteFor, FACING, planOffice, route, tagName, type BotPlan, type OfficePlan, type Room, type Vec2 } from './office-layout';
import { buildingFor } from './floor-layout';
import { statusColor } from './world-layout';

// Look (user 2026-12-04, "it all still looks terrible" -> picked "Sunny toy diorama"): the base sits on a floating
// grass island in warm daylight, like plastic army men set up on a sunny table, dressed with Kenney's CC0 Survival Kit
// models (tents, barrels, crates, fortified fences, trees, rocks; public/rudy-assets/kenney, License.txt).
// RUDY Base: the agent office as an army base (user 2026-12-04: "give more character ... make a theme and follow it,
// I like the army theme"). Pill labels and painted unit-colour room edges; everything else is army: olive-drab toy soldiers with unit armbands, an officer per unit who wears a
// cap, helmets on the troops, salutes when you pick a soldier, sandbags, crates, unit flags, a radar at Command,
// a boom-barrier Checkpoint for bots that need a yes, and a Mess Hall for bots at ease. Stencil labels.

// ── shared materials and geometry (one copy for every desk and bot) ────────────────────────────────────────────────
const phys = (color: string, rough = 0.55, extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: rough, ...extra });
const M = {
  ground: phys('#74b043', 0.95), // island grass
  dirt: phys('#8b6a43', 0.95), // island sides
  dirtDark: phys('#6e5233', 0.95),
  corridor: phys('#c9a66b', 0.95), // packed-dirt road
  plate: phys('#c4b48c', 0.85), // concrete pads
  plateApprovals: phys('#cdb47e', 0.85),
  plateLounge: phys('#bcad86', 0.85),
  white: phys('#58603f', 0.45, { clearcoat: 0.5, clearcoatRoughness: 0.3 }), // olive-drab painted steel (field furniture)
  pale: phys('#a2936a', 0.7), // khaki canvas (folding chairs)
  dark: phys('#22241e', 0.35, { clearcoat: 0.6, clearcoatRoughness: 0.2 }), // gunmetal
  metal: phys('#6d7066', 0.35, { metalness: 0.75 }),
  fabric: phys('#7d7150', 0.9),
  rug: phys('#2a2e1f', 0.95),
  rugTeal: phys('#33301f', 0.95),
  pot: phys('#6b5a3a', 0.8),
  leaf: phys('#4f7a3a', 0.6),
  leafDark: phys('#35552a', 0.6),
  mug: phys('#c9c2ad', 0.5),
  sand: phys('#b29d6a', 0.97), // sandbags
  sandDark: phys('#9a8657', 0.97),
  crate: phys('#7a5c35', 0.85),
  crateBand: phys('#4f3b22', 0.8),
  helmet: phys('#4a6a2a', 0.5, { clearcoat: 0.4 }), // matte olive helmet over the glossy toy body
  brass: phys('#c9a227', 0.3, { metalness: 0.9 }),
  stripeRed: phys('#c23a2b', 0.5),
  stripeWhite: phys('#e9e4d4', 0.5),
  botVisor: phys('#0c0d0a', 0.08, { clearcoat: 1, clearcoatRoughness: 0.03 }),
  botJoint: phys('#2a2c26', 0.35, { metalness: 0.4 }),
  amber: new THREE.MeshStandardMaterial({ color: '#ffb347', emissive: '#ffb347', emissiveIntensity: 2.2, toneMapped: false }), deskTop: phys('#9a6b43', 0.6, { clearcoat: 0.3, clearcoatRoughness: 0.4 }), pencil: phys('#f2c230', 0.5), pencilWood: phys('#e8c99a', 0.8), ceramic: phys('#ece7db', 0.3, { clearcoat: 0.6 }), coffee: phys('#3b2414', 0.15), lampMetal: phys('#2f3a44', 0.35, { metalness: 0.6 }),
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
  helmet: new THREE.SphereGeometry(1, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2),
  band: new THREE.TorusGeometry(1, 0.22, 10, 28),
  dish: new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.38),
  ring: new THREE.RingGeometry(0.82, 1, 48),
};
const statusMats = new Map<string, THREE.MeshStandardMaterial>();
function glow(color: string, intensity = 2) {
  const k = `${color}:${intensity}`;
  if (!statusMats.has(k)) statusMats.set(k, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, toneMapped: false }));
  return statusMats.get(k)!;
}
/** Glossy toy-soldier plastic: olive drab for the troops, khaki for officers. */
const botMats = new Map<string, THREE.MeshPhysicalMaterial>();
function botMat(color: string) {
  if (!botMats.has(color)) {
    botMats.set(color, new THREE.MeshPhysicalMaterial({ color, metalness: 0.05, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.15 }));
  }
  return botMats.get(color)!;
}

/** Status for the office: blocked reads as waiting (troubleshooting lives elsewhere, no alarm red in the room). */
const officeStatus = (s: string) => (s === 'blocked' ? 'waiting' : s);
const EYE = '#a6ff7a'; // night-vision green
const OLIVE = '#6f9a3a'; // plastic army-man green
const KHAKI = '#b8a46c';
const flagMats = new Map<string, THREE.MeshStandardMaterial>();
const flagMat = (c: string) => {
  if (!flagMats.has(c)) flagMats.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, side: THREE.DoubleSide, emissive: c, emissiveIntensity: 0.15 }));
  return flagMats.get(c)!;
};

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
  // flat ring facing up; lit materials need normals or they shade to NaN (which bloom then smears over the frame)
  const nrm = new Float32Array(pts.length * 3); for (let k = 0; k < pts.length; k++) nrm[k * 3 + 1] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  const idx: number[] = [];
  for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; idx.push(k, 4 + n, n, k, 4 + k, 4 + n); }
  g.setIndex(idx);
  return g;
}
const neonMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide }); // painted unit-colour edge
const haloMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });

function NeonEdge({ room, a, b, bright }: { room: Room; a: string; b: string; bright: boolean }) {
  const line = useMemo(() => ringGeometry(room.w, room.d, 0, 0.14, a, b), [room.w, room.d, a, b]);
  const halo = useMemo(() => ringGeometry(room.w, room.d, 0.22, -0.02, a, b), [room.w, room.d, a, b]);
  useEffect(() => () => { line.dispose(); halo.dispose(); }, [line, halo]);
  return (
    <group position={[room.x0 + room.w / 2, 0.068, room.z0 + room.d / 2]}>
      <mesh geometry={line} material={neonMat} dispose={null} />
      {bright && <mesh geometry={halo} material={haloMat} position={[0, -0.01, 0]} dispose={null} />}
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
    x0.font = '400 50px Stencil, Impact, "Arial Black", sans-serif'; const tw = x0.measureText(text).width;
    x0.font = '600 28px Bahnschrift, "Segoe UI", system-ui, sans-serif'; const sw = sub ? x0.measureText(sub).width : 0;
    w = Math.ceil(Math.min(900, Math.max(tw, sw) + pad * 2 + dotW + 12));
  }
  c.width = w; c.height = H;
  const x = c.getContext('2d');
  if (x) {
    x.beginPath(); x.roundRect(4, 4, w - 8, H - 8, (H - 8) / 2);
    x.fillStyle = 'rgba(25,28,19,0.94)'; x.fill();
    x.strokeStyle = 'rgba(201,184,128,0.5)'; x.lineWidth = 3; x.stroke();
    let left = pad;
    if (dot) {
      const cx = pad + dotW / 2 - 6; const cy = H / 2;
      x.beginPath(); x.arc(cx, cy, H * 0.16, 0, Math.PI * 2); x.fillStyle = dot; x.fill();
      x.beginPath(); x.arc(cx, cy, H * 0.16 + 6, 0, Math.PI * 2); x.strokeStyle = `${dot}66`; x.lineWidth = 4; x.stroke();
      left = pad + dotW;
    }
    x.textAlign = 'left'; x.textBaseline = 'middle';
    x.font = '400 50px Stencil, Impact, "Arial Black", sans-serif'; x.fillStyle = '#f1ead6';
    x.fillText(text, left, sub ? 52 : H / 2 + 2, w - left - pad);
    if (sub) { x.font = '600 28px Bahnschrift, "Segoe UI", system-ui, sans-serif'; x.fillStyle = 'rgba(214,201,160,0.8)'; x.fillText(sub, left, 104, w - left - pad); }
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
        {/* olive field desk: thin steel top on two slab legs */}
        <Box p={[0, 0.72, 0]} s={[1.3, 0.045, 0.62]} m={M.white} />
        {[-0.6, 0.6].map((lx) => <Box key={lx} p={[lx, 0.35, 0]} s={[0.045, 0.7, 0.56]} m={M.white} />)}
        {/* monitor facing the bot: its back faces the camera, the screen lights the bot's face */}
        <Box p={[0, 1.02, 0.12]} s={[0.62, 0.38, 0.03]} m={M.dark} />
        <mesh geometry={G.box} material={glow(working ? '#a6ff7a' : '#283020', working ? 1.6 : 0.4)} position={[0, 1.02, 0.1]} scale={[0.56, 0.32, 0.005]} dispose={null} />
        <Box p={[0, 0.8, 0.14]} s={[0.05, 0.12, 0.05]} m={M.pale} shadow={false} />
        <Box p={[0, -0.02 + 0.77, -0.12]} s={[0.4, 0.015, 0.14]} m={M.pale} shadow={false} />
        <Cyl p={[0.48, 0.8, -0.1]} r={0.04} h={0.1} m={M.mug} shadow={false} />
      </group>
    </group>
  );
}

// ── Kenney CC0 models (Survival Kit) ─────────────────────────────────────────────────────────────────────────────
const KENNEY = (name: string) => `/rudy-assets/kenney/${name}.glb`;
/** One Kenney model, cloned so it can be placed many times; ~3.2x puts its 0.5 m tiles at soldier scale. */
function Kenney({ name, p, s = 3.2, r = 0 }: { name: string; p: V3; s?: number; r?: number }) {
  const gltf = useLoader(GLTFLoader, KENNEY(name));
  const obj = useMemo(() => {
    const o = gltf.scene.clone(true);
    o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    return o;
  }, [gltf]);
  return <primitive object={obj} position={p} rotation={[0, r, 0]} scale={s} />;
}

/** Small seeded random so the scenery is the same on every load. */
function seeded(n: number) { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); } /** W3 desk-edge dressing: the base is a toy on a real wooden desk, with a giant pencil, a coffee mug and a desk lamp past its edge. */ const pencilTip = new THREE.ConeGeometry(1, 1, 24); function DeskEdge({ minX, maxX, minZ, maxZ }: { minX: number; maxX: number; minZ: number; maxZ: number }) { const x0 = minX - 4.5; const x1 = maxX + 4.5; const z0 = minZ - 4.5; const z1 = maxZ + 4.5; const y = -3.1; return (<group><mesh geometry={rbox(x1 - x0 + 70, 0.4, z1 - z0 + 50)} material={M.deskTop} position={[(x0 + x1) / 2, y - 0.2, (z0 + z1) / 2]} receiveShadow dispose={null} /><group position={[x0 + 5, y + 0.5, z1 + 3.5]} rotation={[0, 0.3, Math.PI / 2]}><Cyl p={[0, 0, 0]} r={0.5} h={14} m={M.pencil} /><mesh geometry={pencilTip} material={M.pencilWood} position={[0, -7.9, 0]} rotation={[Math.PI, 0, 0]} scale={[0.5, 1.8, 0.5]} castShadow dispose={null} /></group><group position={[x1 + 4, y, z1 - 3]}><Cyl p={[0, 2.2, 0]} r={2.1} h={4.4} m={M.ceramic} /><mesh geometry={G.disc} material={M.coffee} position={[0, 4.41, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={1.85} dispose={null} /><mesh geometry={G.band} material={M.ceramic} position={[2.1, 2.3, 0]} scale={1.1} castShadow dispose={null} /></group><group position={[x0 - 4, y, z0 + 3]}><Cyl p={[0, 0.25, 0]} r={2} h={0.5} m={M.lampMetal} /><Box p={[0.8, 4, 0]} s={[0.35, 8, 0.35]} r={[0, 0, -0.25]} m={M.lampMetal} /><mesh geometry={G.helmet} material={M.lampMetal} position={[2.2, 7.3, 0]} scale={[2.2, 1.6, 2.2]} castShadow dispose={null} /><mesh geometry={G.sphere} material={M.amber} position={[2.2, 7.1, 0]} scale={0.6} dispose={null} /></group>{/* desk props */}</group>); }

/** The floating grass island, a fortified fence round the edge, and trees, rocks and grass on the margins. */
function Island({ minX, maxX, minZ, maxZ }: { minX: number; maxX: number; minZ: number; maxZ: number }) {
  const m = 4.5; // margin around the base
  const x0 = minX - m; const x1 = maxX + m; const z0 = minZ - m; const z1 = maxZ + m;
  const W = x1 - x0; const D = z1 - z0; const cx = (x0 + x1) / 2; const cz = (z0 + z1) / 2;
  const seg = 1.6;
  const fence: { p: V3; r: number }[] = [];
  for (let x = x0 + 0.8; x < x1 - 0.6; x += seg) fence.push({ p: [x + seg / 2, 0, z0 + 0.6], r: 0 });
  for (let z = z0 + 0.8; z < z1 - 0.6; z += seg) { fence.push({ p: [x0 + 0.6, 0, z + seg / 2], r: Math.PI / 2 }); fence.push({ p: [x1 - 0.6, 0, z + seg / 2], r: Math.PI / 2 }); }
  const scatter = useMemo(() => {
    const out: { name: string; p: V3; s: number; r: number }[] = [];
    const names = ['tree', 'tree-tall', 'tree', 'tree-autumn', 'rock-a', 'rock-b', 'rock-c', 'grass-large', 'grass'];
    const low = ['rock-a', 'rock-b', 'rock-c', 'grass-large', 'grass']; // near edge: nothing tall in front of the camera
    for (let i = 0; i < 46; i++) {
      const side = i % 4; const t = seeded(i + 1); const inset = 1.4 + seeded(i + 7) * 2.4;
      const p: V3 = side === 0 ? [x0 + 1.5 + t * (W - 3), 0, z0 + inset] : side === 1 ? [x0 + 1.5 + t * (W - 3), 0, z1 - inset]
        : side === 2 ? [x0 + inset, 0, z0 + 1.5 + t * (D - 3)] : [x1 - inset, 0, z0 + 1.5 + t * (D - 3)];
      const pool = side === 1 ? low : names; const name = pool[Math.floor(seeded(i + 3) * pool.length)];
      out.push({ name, p, s: name.startsWith('tree') ? 3 + seeded(i + 5) * 1.6 : 2.2 + seeded(i + 9) * 0.8, r: seeded(i + 11) * Math.PI * 2 });
    }
    return out;
  }, [x0, z0, x1, z1, W, D]);
  return (
    <group>
      <mesh geometry={rbox(W, 0.6, D)} material={M.ground} position={[cx, -0.3, cz]} receiveShadow dispose={null} />
      <mesh geometry={rbox(W - 0.3, 1.6, D - 0.3)} material={M.dirt} position={[cx, -1.3, cz]} dispose={null} />
      <mesh geometry={rbox(W - 1.6, 1.2, D - 1.6)} material={M.dirtDark} position={[cx, -2.5, cz]} dispose={null} />
      <Suspense fallback={null}>
        {fence.map((f, i) => <Kenney key={i} name="fence-fortified" p={f.p} r={f.r} s={3.1} />)}
        {scatter.map((o, i) => <Kenney key={`s${i}`} name={o.name} p={o.p} s={o.s} r={o.r} />)}
      </Suspense>
    </group>
  );
}

// ── army props ──────────────────────────────────────────────────────────────────────────────────────────────────
/** A curved wall of sandbags, two layers, offset like real bricks. */
const tentCanvas = phys('#6b7a3c', 0.9); const tentDark = phys('#2c3220', 0.95);
const G_prism = new THREE.CylinderGeometry(1, 1, 1, 3, 1); // lies on its side as a ridge tent
/** Olive ridge tent: canvas prism with a dark doorway, stakes and a ridge pole. */
function ArmyTent({ p, yaw = 0 }: { p: V3; yaw?: number }) {
  return (
    <group position={p} rotation={[0, yaw, 0]}>
      <mesh geometry={G_prism} material={tentCanvas} position={[0, 0.62, 0]} rotation={[Math.PI / 2, 0, Math.PI / 2]} scale={[1.25, 2.6, 1.25]} castShadow receiveShadow dispose={null} />
      <mesh geometry={G_prism} material={tentDark} position={[1.31, 0.42, 0]} rotation={[Math.PI / 2, 0, Math.PI / 2]} scale={[0.62, 0.02, 0.62]} dispose={null} />
      <Box p={[0, 1.88, 0]} s={[2.75, 0.05, 0.05]} m={M.crateBand} />
      {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => <Box key={`${sx}${sz}`} p={[sx * 1.45, 0.08, sz * 1.35]} s={[0.06, 0.16, 0.06]} m={M.crateBand} shadow={false} />))}
    </group>
  );
}

function Sandbags({ p, n = 4, yaw = 0 }: { p: V3; n?: number; yaw?: number }) {
  return (
    <group position={p} rotation={[0, yaw, 0]}>
      {Array.from({ length: n }, (_, i) => <Box key={`a${i}`} p={[(i - (n - 1) / 2) * 0.52, 0.1, 0]} s={[0.5, 0.2, 0.3]} m={i % 2 ? M.sand : M.sandDark} />)}
      {Array.from({ length: n - 1 }, (_, i) => <Box key={`b${i}`} p={[(i - (n - 2) / 2) * 0.52, 0.29, 0]} s={[0.5, 0.18, 0.28]} m={i % 2 ? M.sandDark : M.sand} />)}
    </group>
  );
}

function Crate({ p, s = 0.6, yaw = 0 }: { p: V3; s?: number; yaw?: number }) {
  return (
    <group position={p} rotation={[0, yaw, 0]}>
      <Box p={[0, s / 2, 0]} s={[s, s, s]} m={M.crate} />
      <Box p={[0, s / 2, 0]} s={[s + 0.02, s * 0.14, s + 0.02]} m={M.crateBand} shadow={false} />
    </group>
  );
}

/** Unit flag on a pole; the cloth sways a little. */
function Flag({ p, color }: { p: V3; color: string }) {
  const cloth = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => { if (cloth.current) cloth.current.rotation.y = Math.sin(clock.elapsedTime * 1.3 + p[0]) * 0.18; });
  return (
    <group position={p}>
      <Cyl p={[0, 0.06, 0]} r={0.16} h={0.12} m={M.dark} />
      <Cyl p={[0, 1.3, 0]} r={0.025} h={2.6} m={M.metal} />
      <mesh geometry={G.sphere} material={M.brass} position={[0, 2.62, 0]} scale={0.05} dispose={null} />
      <mesh ref={cloth} position={[0, 2.25, 0]} dispose={null}>
        <mesh material={flagMat(color)} position={[0.45, 0, 0]} castShadow dispose={null}><planeGeometry args={[0.9, 0.56]} /></mesh>
      </mesh>
    </group>
  );
}

/** Radar dish on a mast at Command; it sweeps slowly. */
function Radar({ p }: { p: V3 }) {
  const head = useRef<THREE.Group>(null);
  useFrame((_, dt) => { if (head.current) head.current.rotation.y += dt * 0.6; });
  return (
    <group position={p}>
      <Box p={[0, 0.3, 0]} s={[0.7, 0.6, 0.7]} m={M.dark} />
      <Cyl p={[0, 1.1, 0]} r={0.06} h={1.2} m={M.metal} />
      <group ref={head} position={[0, 1.75, 0]}>
        <mesh geometry={G.dish} material={M.white} rotation={[Math.PI / 2 - 0.5, 0, 0]} scale={0.7} castShadow dispose={null} />
        <mesh geometry={G.sphere} material={glow('#a6ff7a', 2)} position={[0, 0.15, 0.35]} scale={0.05} dispose={null} />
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
  const title = room.kind === 'approvals' ? 'CHECKPOINT' : room.kind === 'lounge' ? 'MESS HALL'
    : room.id === 'hq' ? 'COMMAND TENT' : buildingFor(room.id).building !== 'Command tent' ? buildingFor(room.id).building.toUpperCase() + ' · ' + room.label.toUpperCase() : `${room.label.toUpperCase()} UNIT`;
  const sub = room.kind === 'team' ? `${here.length} SOLDIERS · ${working} ON DUTY`
    : room.kind === 'approvals' ? (waiting ? `${waiting} AWAITING CLEARANCE` : 'ALL CLEAR')
      : `${bots.filter((b) => b.goal === 'lounge').length} AT EASE`;
  const plate = room.kind === 'approvals' ? M.plateApprovals : room.kind === 'lounge' ? M.plateLounge : M.plate;
  const [a, b] = room.kind === 'approvals' ? ['#f2b33a', '#f2b33a'] : room.kind === 'lounge' ? ['#f2ead2', '#ffffff'] : [accent, accent];
  const back = room.row === 'back';
  return (
    <group>
      <mesh geometry={rbox(w, 0.12, d)} material={plate} position={[cx, 0.0, cz]} receiveShadow dispose={null}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover({ kind: 'structure', id: room.id }); }}
        onPointerOut={() => onHover(null)}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick(); }}
        onDoubleClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onFly(); }} />
      {hovered && <mesh geometry={G.box} material={glow(a, 0.25)} position={[cx, 0.065, cz]} scale={[w - 0.2, 0.002, d - 0.2]} dispose={null} />}
      <NeonEdge room={room} a={a} b={b} bright={hovered} />
      {/* label pill on the room's corner, like "SAMS HQ" / "Lounge" in the reference */}
      <Pill text={title} sub={sub} dot={room.kind === 'approvals' ? (waiting ? '#ffb347' : '#4be08a') : a}
        position={[x0 + Math.min(3, w * 0.24), 1.2, z0 + 0.15]} height={1.35} />
      {room.kind === 'team' && <TeamScreen x={x0 + w * 0.62} z={z0 + 0.35} accent={a} working={working} total={here.length} />}
      {room.kind === 'team' && <>
        {/* sandbag corner, supply crates and the unit flag */}
        <Sandbags p={[x0 + 1.1, 0.06, back ? z0 + 0.3 : z0 + d - 0.3]} n={3} />
        <Suspense fallback={null}>
          <Kenney name="box-large" p={[x0 + w - 0.7, 0.06, z0 + d - 1.1]} r={0.1} />
          <Kenney name="box" p={[x0 + w - 1.7, 0.06, z0 + d - 0.6]} r={0.5} />
          <Kenney name="box" p={[x0 + w - 0.7, 0.86, z0 + d - 0.9]} r={-0.3} s={2.6} />
          <Kenney name="barrel" p={[x0 + 0.6, 0.06, z0 + d - 0.6]} />
          <Kenney name="barrel" p={[x0 + 1.4, 0.06, z0 + d - 0.5]} r={1} />
          <Kenney name="workbench" p={[x0 + 0.8, 0.06, back ? z0 + 1.3 : z0 + d - 1.6]} r={Math.PI / 2} />
        </Suspense>
        <Flag p={[x0 + w - 0.35, 0.06, back ? z0 + 0.35 : z0 + d - 0.35]} color={accent} />
        {room.id === 'hq' && <Radar p={[x0 + 0.8, 0.06, back ? z0 + d - 0.9 : z0 + 0.9]} />}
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
  const { tex } = useMemo(() => pillTexture('CHECKPOINT', waiting ? `${waiting} AWAITING CLEARANCE · TAP A SOLDIER` : 'ALL CLEAR', waiting ? '#ffb347' : '#9bd14b'), [waiting]);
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
      {/* boom barrier: a red-and-white striped arm across the lane, raised a little when someone is cleared */}
      <group position={[cx + 1.1, 1.0, gateZ + 0.45]} rotation={[0, 0, waiting ? 0 : 0.5]}>
        {Array.from({ length: 6 }, (_, k) => <Box key={k} p={[-0.2 - k * 0.32, 0, 0]} s={[0.32, 0.09, 0.09]} m={k % 2 ? M.stripeWhite : M.stripeRed} shadow={false} />)}
      </group>
      <Box p={[cx + 1.1, 0.5, gateZ + 0.45]} s={[0.22, 1.0, 0.22]} m={M.dark} />
      <Sandbags p={[x0 + w - 1.2, 0, gateZ + 0.2]} n={3} />
      <Suspense fallback={null}><Kenney name="signpost" p={[cx - 1.6, 0, gateZ + 1.0]} s={3.4} r={0.3} /></Suspense>
      {/* the guard booth: a screen facing the queue */}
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
      {/* mess tables: a long table with a bench on each side, one per ~5.5 m */}
      {Array.from({ length: nooks }, (_, i) => {
        const z = z0 + pitch * (i + 0.5);
        return (
          <group key={i} position={[cx, 0, z]}>
            <Box p={[0, 0.72, 0]} s={[2.6, 0.06, 0.9]} m={M.white} />
            {[-1.15, 1.15].map((lx) => <Box key={lx} p={[lx, 0.36, 0]} s={[0.06, 0.7, 0.8]} m={M.white} />)}
            {[-0.75, 0.75].map((bz) => <Box key={bz} p={[0, 0.42, bz]} s={[2.4, 0.06, 0.3]} m={M.pale} />)}
            {[-0.75, 0.75].map((bz) => [-1.05, 1.05].map((lx) => <Box key={`${bz}${lx}`} p={[lx, 0.2, bz]} s={[0.05, 0.4, 0.25]} m={M.dark} shadow={false} />))}
            {[-0.8, 0, 0.8].map((tx) => <Cyl key={tx} p={[tx, 0.8, (i % 2 ? 0.15 : -0.15)]} r={0.05} h={0.1} m={M.mug} />)}
          </group>
        );
      })}
      <Suspense fallback={null}>
        <Kenney name="campfire-pit" p={[x0 + 1.8, 0, z0 + d - 1.8]} s={4} />
        <Kenney name="bedroll" p={[x0 + 0.9, 0, z0 + d - 3.4]} s={3} r={0.3} />
        <Kenney name="barrel" p={[x0 + w - 0.5, 0, z0 + d / 2]} />
      </Suspense>
      <ArmyTent p={[x0 + w - 1.6, 0.06, z0 + 2.0]} />
      <ArmyTent p={[x0 + w - 1.6, 0.06, z0 + d - 2.0]} />
      <pointLight position={[x0 + 1.8, 0.8, z0 + d - 1.8]} color="#ff9c4a" intensity={3} distance={4} />
      <mesh geometry={G.sphere} material={glow('#ff9c4a', 2.5)} position={[x0 + 1.8, 0.35, z0 + d - 1.8]} scale={[0.22, 0.3, 0.22]} dispose={null} />
      <Plant p={[x0 + w - 0.5, 0, z0 + 0.6]} s={1.1} />
      <Plant p={[x0 + w - 0.5, 0, z0 + d - 0.5]} s={0.9} />
    </group>
  );
}

// ── the bots ────────────────────────────────────────────────────────────────────────────────────────────────────
type Rig = { body: THREE.Group | null; head: THREE.Group | null; armL: THREE.Group | null; armR: THREE.Group | null; legL: THREE.Group | null; legR: THREE.Group | null };
const WALK = 1.5; // metres a second: an unhurried office walk
const SCR = new THREE.Vector3();

function Bot({ plan, bot, mission, selected, hovered, onHover, onPick, reduced, accent, officer }: {
  plan: OfficePlan; bot: BotPlan; mission: RudyMission; selected: boolean; hovered: boolean;
  onHover: (h: Hover) => void; onPick: () => void; reduced: boolean; accent: string; officer: boolean;
}) {
  const root = useRef<THREE.Group>(null);
  const rig = useRef<Rig>({ body: null, head: null, armL: null, armR: null, legL: null, legR: null });
  const status = officeStatus(mission.status);
  const color = statusColor(status);
  const nav = useRef<{ path: Vec2[]; at: { roomId: string; at: Vec2 }; linger: number; n: number }>({ path: [], at: { roomId: bot.roomId, at: bot.spot }, linger: 4, n: 0 });
  const [seated, setSeated] = useState(bot.goal === 'desk');
  const [clip, setClip] = useState<AgentClip>('idle');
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
  const body = botMat(officer ? KHAKI : OLIVE);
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
    const want: AgentClip = moving ? 'walk' : selected ? 'done' : bot.goal === 'approvals' ? 'wait'
      : bot.goal === 'desk' && working ? 'work' : 'idle';
    if (want !== clip) setClip(want);
    // Pose: sitting on the chair, walking, typing, idling, or a hand up at Approvals.
    const still = reduced ? 0 : 1;
    R.body.position.y = sit ? 0.06 : moving ? Math.abs(Math.sin(t * 9)) * 0.035 * still : Math.sin(t * 1.6) * 0.008 * still;
    const legSwing = moving ? Math.sin(t * 9) * 0.6 : 0;
    if (R.legL && R.legR) { R.legL.rotation.x = sit ? -1.45 : legSwing; R.legR.rotation.x = sit ? -1.45 : -legSwing; }
    if (R.armL && R.armR) {
      if (selected && !moving && !sit) { R.armL.rotation.set(0, 0, 0.1); R.armR.rotation.set(-2.75, 0, -0.75); } // salute
      else if (moving) { R.armL.rotation.set(-legSwing * 0.8, 0, 0.12); R.armR.rotation.set(legSwing * 0.8, 0, -0.12); }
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
      <group ref={(o) => { rig.current.body = o; }}>
        {/* rigged, animated low-poly soldier (Quaternius CC0, public/rudy/models); officers use the officer figure */}
        <Suspense fallback={null}><RudyGlbAgent clip={clip} tint={accent} officer={officer} scale={SOLDIER_SCALE} /></Suspense>
      </group>
      {!showTag && status !== 'done' && <mesh geometry={G.sphere} material={glow(color, 2)} position={[0, 2.12, 0]} scale={0.08} dispose={null} />} {!showTag && emoteFor(mission.status) && <Pill text={emoteFor(mission.status)} position={[0, 2.55, 0]} height={0.34} />}
      <Pill text={`${officer ? 'CPT' : 'PVT'} ${tagName(mission).toUpperCase()}`} dot={color} position={[0, 2.32, 0]} height={0.42} visible={showTag} />
    </group>
  );
}

// ── the scene ───────────────────────────────────────────────────────────────────────────────────────────────────
// Each unit (team room) has one colour; every soldier wears it on an armband and helmet stripe.
const TEAM_ACCENTS = ['#d94f3d', '#e8b23a', '#4f8fd9', '#e8e3d0', '#9bd14b', '#c96bd9', '#3fc2c2', '#ff8a3c']; // unit colours: armbands, flags, edges
const accentFor = (id: string) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return TEAM_ACCENTS[h % TEAM_ACCENTS.length]; };

/** Camera: three-quarter from the front-left and high, like the reference office. */
export function officeCamera(plan: OfficePlan): { position: V3; fov: number; target: V3 } {
  const span = Math.max(plan.width, plan.depth * 1.6, 12);
  const dist = span * 0.84;
  const xs = plan.rooms.flatMap((r) => [r.x0, r.x0 + r.w]); const zs = plan.rooms.flatMap((r) => [r.z0, r.z0 + r.d]);
  const cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  const cz = zs.length ? (Math.min(...zs) + Math.max(...zs)) / 2 : 0;
  return { position: [cx - dist * 0.3, dist * 0.72, cz + dist * 0.78], fov: 34, target: [cx, -0.5, cz + dist * 0.05] };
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
    scene.environmentIntensity = 0.4;
    return () => { scene.environment = null; env.dispose(); pmrem.dispose(); room.dispose(); };
  }, [gl, scene]);
  return null;
}

/** Post: ambient occlusion, then bloom so the neon edges, eyes and screens glow like the reference (free, three.js passes). */
function Bloom() {
  const { gl, scene, camera, size } = useThree();
  const tilt = useMemo<{ h?: ShaderPass; v?: ShaderPass }>(() => ({}), []);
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
    c.addPass(new UnrealBloomPass(new THREE.Vector2(size.width, size.height), 0.28, 0.35, 1.6));
    // Tilt-shift: blur the top and bottom of the frame so the base reads as a miniature on a table.
    const th = new ShaderPass(HorizontalTiltShiftShader); const tv = new ShaderPass(VerticalTiltShiftShader);
    th.uniforms.h.value = 1.1 / size.width; tv.uniforms.v.value = 1.1 / size.height; th.uniforms.r.value = 0.55; tv.uniforms.r.value = 0.55;
    tilt.h = th; tilt.v = tv;
    c.addPass(th); c.addPass(tv);
    const vig = new ShaderPass(VignetteShader); vig.uniforms.offset.value = 0.95; vig.uniforms.darkness.value = 1.15;
    c.addPass(vig);
    c.addPass(new OutputPass());
    return c;
  }, [gl, scene, camera]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    composer.setPixelRatio(gl.getPixelRatio()); composer.setSize(size.width, size.height);
    if (tilt.h) tilt.h.uniforms.h.value = 1.1 / size.width;
    if (tilt.v) tilt.v.uniforms.v.value = 1.1 / size.height;
  }, [composer, gl, size.width, size.height]);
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
  // One officer per unit: the first soldier assigned to each team room.
  const officers = useMemo(() => {
    const seen = new Set<string>(); const out = new Set<string>();
    for (const b of plan.bots) if (!seen.has(b.desk.roomId)) { seen.add(b.desk.roomId); out.add(b.missionId); }
    return out;
  }, [plan]);
  const xs = plan.rooms.flatMap((r) => [r.x0, r.x0 + r.w]); const zs = plan.rooms.flatMap((r) => [r.z0, r.z0 + r.d]);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const cam = officeCamera(plan);
  // W5 day/night: the diorama's sky, sun and fill light follow the local clock (re-read when the scene re-renders).
  const sky = dioramaSky(skyFor(new Date().getHours(), 0, 1).phase);
  const S = Math.max(maxX - minX, maxZ - minZ) / 2 + 4;
  // Neon breathing (Build List, local builder B060): room outlines gently pulse; still when reduced motion is on.
  useFrame(({ clock }) => { haloMat.opacity = reduced ? 0.16 : 0.16 + Math.sin(clock.elapsedTime * 1.4) * 0.06; });
  return (
    <>
      <color attach="background" args={[sky.sky]} />
      <fog attach="fog" args={[sky.sky, cam.position[1] * 2.2, cam.position[1] * 4.5]} />
      <StudioEnvironment />
      <Bloom />
      <hemisphereLight args={['#dcefff', '#6f8a4a', sky.hemi]} />
      {/* warm late-morning sun from the front left: long soft toy shadows */}
      <directionalLight position={[minX - 8, 32, maxZ + 10]} intensity={sky.sun} color={sky.sunColor} castShadow
        shadow-mapSize={[4096, 4096]} shadow-bias={-0.0012} shadow-normalBias={0.06}
        shadow-camera-left={-S} shadow-camera-right={S} shadow-camera-top={S} shadow-camera-bottom={-S} shadow-camera-near={1} shadow-camera-far={100} />
      <directionalLight position={[maxX + 6, 6, minZ - 8]} intensity={0.45} color="#bcdcff" />
      <Island minX={minX} maxX={maxX} minZ={minZ} maxZ={maxZ} /> <DeskEdge minX={minX} maxX={maxX} minZ={minZ} maxZ={maxZ} />
      {/* packed-dirt road between the two rows of rooms, with painted hazard lines */}
      <mesh geometry={rbox(maxX - minX + 6, 0.04, 2.6)} material={M.corridor} position={[(minX + maxX) / 2, 0.01, 0]} receiveShadow dispose={null} />
      {plan.rooms.map((r) => (
        <RoomView key={r.id} room={r} bots={plan.bots} missions={byId} hovered={hover?.kind === 'structure' && hover.id === r.id}
          accent={accentFor(r.id)} onHover={setHover} onPick={() => r.kind === 'team' && onStationSelect(r.id)}
          onFly={() => onFocus([r.x0 + r.w / 2, 0, r.z0 + r.d / 2])} />
      ))}
      {plan.bots.filter((b) => b.goal === 'desk').map((b) => {
        const m = byId.get(b.missionId)!;
        return <DeskSet key={`d-${b.missionId}`} desk={b.desk.desk} seat={b.desk.seat} working={officeStatus(m.status) === 'working' && b.goal === 'desk'} />;
      })}
      {plan.bots.map((b) => (
        <Bot key={b.missionId} plan={plan} bot={b} mission={byId.get(b.missionId)!} accent={accentFor(b.desk.roomId)} officer={officers.has(b.missionId)}
          selected={b.missionId === selectedId} hovered={hover?.kind === 'unit' && hover.id === b.missionId}
          onHover={setHover} onPick={() => onSelect(b.missionId)} reduced={reduced} />
      ))}
      <FrameOnce position={cam.position} target={cam.target} />
      <Controls target={cam.target} focus={focus} focusDistance={9} minDistance={3} maxDistance={cam.position[1] * 2.2} reduced={reduced} />
    </>
  );
}
