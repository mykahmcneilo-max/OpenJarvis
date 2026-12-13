import { Suspense, useEffect, useMemo, useState } from 'react';
import { Canvas, useLoader, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// The RUDY island (kept from the army-base diorama, 2026-12-13): six buildings, each one a real part of the app.
// Renders only when something changes (frameloop "demand") so the GPU stays free for the language models.

import { BUILDINGS, type Building, type BuildingId } from './buildings';

const BASE = import.meta.env.BASE_URL;
const mat = (color: string, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness });
const M = {
  grass: mat('#7ccf52', 0.95), grassDark: mat('#5fb340', 0.95), sand: mat('#f3dc9b', 1), dirt: mat('#a57a4f', 1),
  dirtDark: mat('#7d5a3a', 1), path: mat('#efd9a7', 1), water: new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.92 }),
  plaza: mat('#f8ecd0', 0.9),
};
const padMats = new Map<string, THREE.MeshStandardMaterial>();
const padMat = (c: string, lit: boolean) => {
  const k = c + lit;
  if (!padMats.has(k)) padMats.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, emissive: c, emissiveIntensity: lit ? 0.55 : 0.12 }));
  return padMats.get(k)!;
};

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
    const c = document.createElement('canvas'); c.width = 512; c.height = 160;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.roundRect(14, 22, 484, 124, 62); g.fill();
    g.fillStyle = b.color; g.beginPath(); g.roundRect(8, 10, 484, 124, 62); g.fill();
    g.strokeStyle = 'white'; g.lineWidth = 8; g.stroke();
    g.font = '64px "Segoe UI Emoji", sans-serif'; g.textBaseline = 'middle'; g.fillText(b.emoji, 40, 74);
    g.fillStyle = 'white'; g.font = '800 54px "Segoe UI", system-ui, sans-serif'; g.fillText(b.label, 124, 76);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }, [b]);
  const s = lit ? 1.12 : 1;
  return (
    <sprite position={[0, 10.5, 0]} scale={[8.4 * s, 2.6 * s, 1]} renderOrder={10}>
      <spriteMaterial map={tex} depthTest={false} transparent />
    </sprite>
  );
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
        <cylinderGeometry args={[6.2, 6.5, 0.25, 48]} />
      </mesh>
      <mesh material={M.plaza} position={[0, 0.27, 0]} receiveShadow>
        <cylinderGeometry args={[5.6, 5.6, 0.08, 48]} />
      </mesh>
      <group scale={lit ? 1.06 : 1} position={[0, 0.3, 0]}>
        {/* glTF fronts are open toward -Z; turn them to face the camera */}
        <Glb url={`${BASE}b/${b.glb}.glb`} p={[0, 0, 0]} r={Math.PI} s={1.25} />
      </group>
      <Label b={b} lit={lit} />
    </group>
  );
}

function Scenery() {
  const props = useMemo(() => {
    const out: { name: string; p: [number, number, number]; s: number; r: number }[] = [];
    const names = ['tree', 'tree-tall', 'tree-autumn', 'tree', 'rock-a', 'rock-b', 'grass-large'];
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2 + seeded(i) * 0.12;
      const front = Math.sin(a) > 0.55; // keep tall things out of the camera's way at the front
      const rad = 24 + seeded(i + 3) * 2.5;
      const pool = front ? ['rock-a', 'rock-b', 'grass-large'] : names;
      const name = pool[Math.floor(seeded(i + 7) * pool.length)];
      out.push({ name, p: [Math.cos(a) * rad, 0.3, Math.sin(a) * rad * 0.85], s: name.startsWith('tree') ? 3.2 + seeded(i + 5) * 1.6 : 2.4, r: seeded(i + 11) * 6.28 });
    }
    return out;
  }, []);
  return <>{props.map((o, i) => <Glb key={i} url={`${BASE}k/${o.name}.glb`} p={o.p} s={o.s} r={o.r} />)}</>;
}

function Ground() {
  return (
    <group>
      <mesh material={M.water} rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.2, 0]} receiveShadow>
        <circleGeometry args={[160, 64]} />
      </mesh>
      <mesh material={M.sand} position={[0, -0.75, 0]} scale={[1, 1, 0.85]} receiveShadow>
        <cylinderGeometry args={[31, 33, 1, 72]} />
      </mesh>
      <mesh material={M.grass} position={[0, -0.1, 0]} scale={[1, 1, 0.85]} receiveShadow>
        <cylinderGeometry args={[28.5, 29.5, 0.6, 72]} />
      </mesh>
      <mesh material={M.dirt} position={[0, -2.6, 0]} scale={[1, 1, 0.85]}>
        <cylinderGeometry args={[33, 24, 3, 72]} />
      </mesh>
      <mesh material={M.dirtDark} position={[0, -5.6, 0]} scale={[1, 1, 0.85]}>
        <coneGeometry args={[24, 9, 48]} />
      </mesh>
      {/* sandy paths from the plaza to every building */}
      {BUILDINGS.map((b) => {
        const len = Math.hypot(b.at[0], b.at[1]);
        return (
          <mesh key={b.id} material={M.path} position={[b.at[0] / 2, 0.21, b.at[1] / 2]} rotation={[0, -Math.atan2(b.at[1], b.at[0]), 0]} receiveShadow>
            <boxGeometry args={[len, 0.04, 2.4]} />
          </mesh>
        );
      })}
      <mesh material={M.path} position={[0, 0.22, 0]} receiveShadow>
        <cylinderGeometry args={[4.2, 4.2, 0.05, 40]} />
      </mesh>
    </group>
  );
}

function Controls() {
  const { camera, gl, invalidate } = useThree();
  useEffect(() => {
    const c = new OrbitControls(camera, gl.domElement);
    c.target.set(0, 0, -1);
    c.enablePan = false; c.minDistance = 22; c.maxDistance = 75;
    c.minPolarAngle = 0.35; c.maxPolarAngle = 1.15;
    c.minAzimuthAngle = -0.9; c.maxAzimuthAngle = 0.9;
    c.update();
    c.addEventListener('change', () => invalidate());
    return () => c.dispose();
  }, [camera, gl, invalidate]);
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { invalidate(); }, deps);
  return null;
}

export function Island({ active, onPick }: { active: BuildingId | null; onPick: (id: BuildingId) => void }) {
  const [hover, setHover] = useState<BuildingId | null>(null);
  return (
    <Canvas className="island" frameloop="demand" shadows dpr={[1, 1.5]}
      camera={{ position: [0, 30, 40], fov: 40, near: 1, far: 400 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.1; }}
      onPointerMissed={() => setHover(null)}>
      <color attach="background" args={['#9fdcff']} />
      <fog attach="fog" args={['#9fdcff', 90, 190]} />
      <Env />
      <hemisphereLight args={['#e0f2ff', '#7cb342', 0.9]} />
      <directionalLight position={[-24, 40, 28]} intensity={2.2} color="#fff3dc" castShadow
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0008} shadow-normalBias={0.05}
        shadow-camera-left={-36} shadow-camera-right={36} shadow-camera-top={36} shadow-camera-bottom={-36} />
      <Ground />
      <Suspense fallback={null}>
        {BUILDINGS.map((b) => (
          <BuildingView key={b.id} b={b} hovered={hover === b.id} active={active === b.id} onHover={setHover} onPick={onPick} />
        ))}
        <Scenery />
      </Suspense>
      <Controls />
      <Invalidate deps={[hover, active]} />
    </Canvas>
  );
}
