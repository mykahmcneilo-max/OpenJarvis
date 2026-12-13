import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useLoader, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BUILDINGS, type Building, type BuildingId } from './buildings';

// The RUDY island (kept from the army-base diorama, 2026-12-13): every building is a real part of the app.
// Renders only when something changes (frameloop "demand") so the GPU stays free for the language models.
// The sky follows the clock (day, golden hour, night), like the old base did.

const BASE = import.meta.env.BASE_URL;
const mat = (color: string, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness });
const M = {
  grass: mat('#7ccf52', 0.95), sand: mat('#f6dfa0', 1), dirt: mat('#a57a4f', 1), dirtDark: mat('#7d5a3a', 1),
  path: mat('#f2dcaa', 1), plaza: mat('#fbf1da', 0.9), cloud: mat('#ffffff', 1),
  water: new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.15, metalness: 0.15, transparent: true, opacity: 0.94 }),
  foam: new THREE.MeshStandardMaterial({ color: '#e0f7ff', roughness: 0.9, transparent: true, opacity: 0.75 }),
};
const padMats = new Map<string, THREE.MeshStandardMaterial>();
const padMat = (c: string, lit: boolean) => {
  const k = c + lit;
  if (!padMats.has(k)) padMats.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, emissive: c, emissiveIntensity: lit ? 0.6 : 0.14 }));
  return padMats.get(k)!;
};

type Sky = { sky: string; hemi: number; sun: number; sunColor: string; night: boolean };
export function skyNow(h = new Date().getHours()): Sky {
  if (h >= 7 && h < 17) return { sky: '#9fdcff', hemi: 0.95, sun: 2.3, sunColor: '#fff3dc', night: false };
  if (h >= 17 && h < 20) return { sky: '#ffc59e', hemi: 0.8, sun: 1.9, sunColor: '#ffb070', night: false };
  if (h >= 5 && h < 7) return { sky: '#ffd6c2', hemi: 0.75, sun: 1.6, sunColor: '#ffc99a', night: false };
  return { sky: '#26355e', hemi: 0.55, sun: 0.9, sunColor: '#a9c4ff', night: true };
}

function seeded(n: number) { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); }

function Glb({ url, p, s = 1, r = 0 }: { url: string; p: [number, number, number]; s?: number; r?: number }) {
  const gltf = useLoader(GLTFLoader, url);
  const obj = useMemo(() => {
    const o = gltf.scene.clone(true);
    o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    return o;
  }, [gltf]);
  return <primitive object={obj} position={p} rotation={[0, r, 0]} scale={s} />;
}

/** A chunky colourful name tag that always faces the camera. */
function Label({ b, lit }: { b: Building; lit: boolean }) {
  const tex = useMemo(() => {
    const c = document.createElement('canvas'); c.width = 560; c.height = 170;
    const g = c.getContext('2d')!;
    const w = 540;
    g.fillStyle = 'rgba(15,30,60,0.25)'; g.beginPath(); g.roundRect(12, 26, w - 4, 128, 64); g.fill();
    const grad = g.createLinearGradient(0, 10, 0, 140);
    grad.addColorStop(0, b.color); grad.addColorStop(1, shade(b.color, -0.18));
    g.fillStyle = grad; g.beginPath(); g.roundRect(8, 10, w - 4, 128, 64); g.fill();
    g.strokeStyle = 'white'; g.lineWidth = 9; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.roundRect(30, 20, w - 50, 44, 22); g.fill();
    g.font = '62px "Segoe UI Emoji", sans-serif'; g.textBaseline = 'middle'; g.fillStyle = 'white'; g.fillText(b.emoji, 38, 76);
    g.font = '600 58px "Fredoka", "Segoe UI", system-ui, sans-serif'; g.lineWidth = 10; g.strokeStyle = shade(b.color, -0.35);
    g.strokeText(b.label, 124, 78); g.fillText(b.label, 124, 78);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }, [b]);
  const s = lit ? 1.14 : 1;
  return (
    <sprite position={[0, 10.8, 0]} scale={[9 * s, 2.73 * s, 1]} renderOrder={10}>
      <spriteMaterial map={tex} depthTest={false} transparent />
    </sprite>
  );
}

function shade(hex: string, f: number) {
  const c = new THREE.Color(hex);
  return '#' + (f < 0 ? c.lerp(new THREE.Color('#000000'), -f) : c.lerp(new THREE.Color('#ffffff'), f)).getHexString();
}

function BuildingView({ b, hovered, active, onHover, onPick }: {
  b: Building; hovered: boolean; active: boolean; onHover: (id: BuildingId | null) => void; onPick: (id: BuildingId) => void;
}) {
  const lit = hovered || active;
  const over = (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover(b.id); document.body.style.cursor = 'pointer'; };
  const out = () => { onHover(null); document.body.style.cursor = ''; };
  return (
    <group position={[b.at[0], 0, b.at[1]]} onPointerOver={over} onPointerOut={out}
      onClick={(e) => { e.stopPropagation(); onPick(b.id); }}>
      <mesh material={padMat(b.color, lit)} position={[0, 0.12, 0]} receiveShadow>
        <cylinderGeometry args={[6.2, 6.6, 0.3, 48]} />
      </mesh>
      <mesh material={M.plaza} position={[0, 0.3, 0]} receiveShadow>
        <cylinderGeometry args={[5.5, 5.5, 0.08, 48]} />
      </mesh>
      <group scale={lit ? 1.07 : 1} position={[0, 0.34, 0]}>
        {/* glTF fronts are open toward -Z; turn them to face the camera */}
        <Glb url={`${BASE}b/${b.glb}.glb`} p={[0, 0, 0]} r={Math.PI} s={1.15} />
      </group>
      <Label b={b} lit={lit} />
    </group>
  );
}

const RX = 35; const RZ = 27; // island radii
function Scenery() {
  const props = useMemo(() => {
    const out: { name: string; p: [number, number, number]; s: number; r: number }[] = [];
    const names = ['tree', 'tree-tall', 'tree-autumn', 'tree', 'rock-a', 'rock-b', 'grass-large'];
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2 + seeded(i) * 0.1;
      const front = Math.sin(a) > 0.35; // nothing tall at the front, where the camera looks in
      const k = 0.9 + seeded(i + 3) * 0.06;
      const pool = front ? ['rock-a', 'rock-b', 'grass-large', 'barrel'] : names;
      const name = pool[Math.floor(seeded(i + 7) * pool.length)];
      out.push({ name, p: [Math.cos(a) * RX * k, 0.3, Math.sin(a) * RZ * k], s: name.startsWith('tree') ? 3.4 + seeded(i + 5) * 1.8 : 2.4, r: seeded(i + 11) * 6.28 });
    }
    return out;
  }, []);
  return <>{props.map((o, i) => <Glb key={i} url={`${BASE}k/${o.name}.glb`} p={o.p} s={o.s} r={o.r} />)}</>;
}

function Clouds({ night }: { night: boolean }) {
  const puffs = useMemo(() => Array.from({ length: 7 }, (_, i) => ({
    p: [-70 + i * 24 + seeded(i) * 10, 26 + seeded(i + 1) * 10, -70 - seeded(i + 2) * 30] as [number, number, number],
    s: 4 + seeded(i + 3) * 3,
  })), []);
  return (
    <group>
      {puffs.map((c, i) => (
        <group key={i} position={c.p} scale={c.s}>
          {[[-1.3, 0, 0, 1], [0, 0.4, 0, 1.4], [1.4, 0.1, 0, 1.05], [0.4, -0.3, 0.6, 1]].map(([x, y, z, r], j) => (
            <mesh key={j} material={M.cloud} position={[x, y, z]} scale={[r * 1.3, r, r]}>
              <sphereGeometry args={[1, 16, 12]} />
            </mesh>
          ))}
        </group>
      ))}
      {night && <Stars />}
    </group>
  );
}

function Stars() {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry(); const n = 300; const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos.set([(seeded(i) - 0.5) * 400, 40 + seeded(i + 9) * 120, -120 - seeded(i + 5) * 120], i * 3); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); return g;
  }, []);
  return <points geometry={geo}><pointsMaterial color="#ffffff" size={1.2} sizeAttenuation={false} /></points>;
}

function Ground() {
  return (
    <group>
      <mesh material={M.water} rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.2, 0]} receiveShadow>
        <circleGeometry args={[220, 64]} />
      </mesh>
      <mesh material={M.foam} rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.15, 0]} scale={[1, RZ / RX, 1]}>
        <ringGeometry args={[RX + 3.5, RX + 5.5, 80]} />
      </mesh>
      <mesh material={M.sand} position={[0, -0.75, 0]} scale={[1, 1, RZ / RX]} receiveShadow>
        <cylinderGeometry args={[RX + 2.5, RX + 4.5, 1, 80]} />
      </mesh>
      <mesh material={M.grass} position={[0, -0.1, 0]} scale={[1, 1, RZ / RX]} receiveShadow>
        <cylinderGeometry args={[RX, RX + 1, 0.6, 80]} />
      </mesh>
      <mesh material={M.dirt} position={[0, -2.6, 0]} scale={[1, 1, RZ / RX]}>
        <cylinderGeometry args={[RX + 4.4, RX - 6, 3, 80]} />
      </mesh>
      {BUILDINGS.map((b) => {
        const len = Math.hypot(b.at[0], b.at[1]);
        return (
          <mesh key={b.id} material={M.path} position={[b.at[0] / 2, 0.21, b.at[1] / 2]} rotation={[0, -Math.atan2(b.at[1], b.at[0]), 0]} receiveShadow>
            <boxGeometry args={[len, 0.04, 2.4]} />
          </mesh>
        );
      })}
      <mesh material={M.path} position={[0, 0.22, 0]} receiveShadow>
        <cylinderGeometry args={[5, 5, 0.05, 40]} />
      </mesh>
      <Glb url={`${BASE}k/signpost.glb`} p={[0, 0.3, 0]} s={3} />
    </group>
  );
}

export type Focus = { at: [number, number, number] | null; n: number };
export const HOME_CAM = { pos: new THREE.Vector3(0, 40, 50), target: new THREE.Vector3(0, 0, -1) };

function Controls({ focus }: { focus: Focus }) {
  const { camera, gl, invalidate } = useThree();
  const ctl = useRef<OrbitControls | null>(null);
  const goal = useRef<{ t: THREE.Vector3; c: THREE.Vector3 } | null>(null);
  useEffect(() => {
    const c = new OrbitControls(camera, gl.domElement);
    c.target.copy(HOME_CAM.target);
    c.enablePan = false; c.minDistance = 18; c.maxDistance = 90;
    c.minPolarAngle = 0.35; c.maxPolarAngle = 1.15;
    c.minAzimuthAngle = -0.9; c.maxAzimuthAngle = 0.9;
    c.update();
    c.addEventListener('change', () => invalidate());
    c.addEventListener('start', () => { goal.current = null; });
    ctl.current = c;
    return () => c.dispose();
  }, [camera, gl, invalidate]);
  useEffect(() => {
    if (!focus.n) return;
    if (!focus.at) goal.current = { t: HOME_CAM.target.clone(), c: HOME_CAM.pos.clone() };
    else {
      const t = new THREE.Vector3(...focus.at).add(new THREE.Vector3(0, 3, 0));
      goal.current = { t, c: t.clone().add(new THREE.Vector3(0, 30, 38)) };
    }
    invalidate();
  }, [focus.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(() => {
    const g = goal.current; const c = ctl.current;
    if (!g || !c) return;
    c.target.lerp(g.t, 0.12); camera.position.lerp(g.c, 0.12); c.update();
    if (camera.position.distanceTo(g.c) < 0.05) goal.current = null; else invalidate();
  });
  return null;
}

function Env() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env; scene.environmentIntensity = 0.35;
    return () => { scene.environment = null; env.dispose(); pmrem.dispose(); };
  }, [gl, scene]);
  return null;
}

function Invalidate({ deps }: { deps: unknown[] }) {
  const { invalidate } = useThree();
  useEffect(() => { invalidate(); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Tells the app the buildings have loaded and a real frame is on screen, so the 2D map can step aside.
function Ready({ onReady }: { onReady: () => void }) {
  const { invalidate } = useThree();
  useEffect(() => { invalidate(); const t = setTimeout(onReady, 120); return () => clearTimeout(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export function Island({ active, onPick, focus, onReady }: { active: BuildingId | null; onPick: (id: BuildingId) => void; focus: Focus; onReady?: () => void }) {
  const [hover, setHover] = useState<BuildingId | null>(null);
  const [sky, setSky] = useState(skyNow);
  useEffect(() => { const t = setInterval(() => setSky(skyNow()), 5 * 60_000); return () => clearInterval(t); }, []);
  return (
    <Canvas className="island" frameloop="demand" shadows dpr={[1, 1.5]}
      camera={{ position: HOME_CAM.pos.toArray(), fov: 40, near: 1, far: 600 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.1; }}
      onPointerMissed={() => setHover(null)}>
      <color attach="background" args={[sky.sky]} />
      <fog attach="fog" args={[sky.sky, 110, 260]} />
      <Env />
      <hemisphereLight args={['#e0f2ff', '#7cb342', sky.hemi]} />
      <directionalLight position={[-30, 46, 30]} intensity={sky.sun} color={sky.sunColor} castShadow
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0008} shadow-normalBias={0.05}
        shadow-camera-left={-44} shadow-camera-right={44} shadow-camera-top={44} shadow-camera-bottom={-44} />
      <Ground />
      <Clouds night={sky.night} />
      <Suspense fallback={null}>
        {BUILDINGS.map((b) => (
          <BuildingView key={b.id} b={b} hovered={hover === b.id} active={active === b.id} onHover={setHover} onPick={onPick} />
        ))}
        <Scenery />
        {onReady && <Ready onReady={onReady} />}
      </Suspense>
      <Controls focus={focus} />
      <Invalidate deps={[hover, active, sky]} />
    </Canvas>
  );
}
