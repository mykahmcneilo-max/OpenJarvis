// Cheap ambient life: shimmering sea around the island and flags that sway. Both freeze under reduced motion.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { WATER_TOP } from './grounding';
import { shoreRibbon } from './island-mesh';
import { ISLANDS, type Island } from './biome-layout';
import { BURST_COUNT, BURST_SECONDS, burstVelocity, fillBurst, INTRO_SECONDS, introPose } from './wow';

function rippleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    for (let i = 0; i < 46; i++) {
      const x = (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1 * 128; const y = (Math.sin(i * 78.233) * 12543.123 % 1 + 1) % 1 * 128;
      ctx.strokeStyle = `rgba(255,255,255,${0.12 + (i % 4) * 0.05})`; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.ellipse(x, y, 5 + (i % 5) * 2, 1.6, 0, 0, Math.PI * 2); ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(80, 80);
  return t;
}

/** Open water out to the horizon with a drifting highlight layer; sits just under the rim water tiles. */
export function RudySea({ reduced }: { reduced: boolean }) {
  const ripple = useMemo(rippleTexture, []);
  useEffect(() => () => ripple.dispose(), [ripple]);
  const base = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    if (reduced) return;
    const t = clock.elapsedTime;
    ripple.offset.set(t * 0.012, t * 0.007);
    if (base.current) base.current.emissiveIntensity = 0.16 + Math.sin(t * 0.8) * 0.05;
  });
  return (
    <group position={[0, WATER_TOP - 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh receiveShadow><circleGeometry args={[750, 48]} /><meshStandardMaterial ref={base} color="#3f8fc4" emissive="#2a7fb8" emissiveIntensity={0.16} roughness={0.35} metalness={0.1} /></mesh>
      <mesh position={[0, 0, 0.02]}><circleGeometry args={[750, 48]} /><meshBasicMaterial map={ripple} transparent opacity={0.55} depthWrite={false} fog /></mesh>
    </group>
  );
}

/** Wraps a flag (or banner) so it sways gently in the wind. */
export function Sway({ position, phase = 0, reduced, children }: { position: [number, number, number]; phase?: number; reduced: boolean; children: ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!g.current || reduced) return;
    const t = clock.elapsedTime * 1.6 + phase;
    g.current.rotation.y = Math.sin(t) * 0.16;
    g.current.rotation.z = Math.sin(t * 1.7) * 0.03;
  });
  return <group ref={g} position={position}>{children}</group>;
}

function FoamRing({ island, reduced }: { island: Island; reduced: boolean }) {
  const a = useRef<THREE.Mesh>(null); const b = useRef<THREE.Mesh>(null);
  const ma = useRef<THREE.MeshBasicMaterial>(null); const mb = useRef<THREE.MeshBasicMaterial>(null);
  const geo = useMemo(() => {
    const r = shoreRibbon(island.spec, 0.985, 1.045); const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(r.positions, 3)); g.setIndex(new THREE.BufferAttribute(r.indices, 1));
    return g;
  }, [island]);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame(({ clock }) => {
    const t = reduced ? 0 : clock.elapsedTime * 0.45;
    const pulse = (mesh: THREE.Mesh | null, mat: THREE.MeshBasicMaterial | null, ph: number) => {
      if (!mesh || !mat) return;
      const u = (t + ph) % 1;
      mesh.scale.setScalar(1 + u * 0.035);
      mat.opacity = reduced ? 0.4 : 0.55 * Math.sin(u * Math.PI);
    };
    pulse(a.current, ma.current, 0); pulse(b.current, mb.current, 0.5);
  });
  return (
    <group position={[island.center[0], WATER_TOP + 0.03, island.center[1]]} rotation={[0, 0, 0]}>
      <mesh ref={a} geometry={geo}><meshBasicMaterial ref={ma} color="#ffffff" transparent opacity={0.4} depthWrite={false} fog /></mesh>
      <mesh ref={b} geometry={geo}><meshBasicMaterial ref={mb} color="#e6f7ff" transparent opacity={0.3} depthWrite={false} fog /></mesh>
    </group>
  );
}

/** Two breathing foam rings along each island's shore, out of phase, so every coast reads as surf. */
export function RudyFoam({ reduced }: { reduced: boolean }) {
  return <>{ISLANDS.map((i) => <FoamRing key={i.id} island={i} reduced={reduced} />)}</>;
}

/** Opening camera sweep: swings in from high above the sea and settles at home. Any pointer press ends it; skipped under reduced motion. */
export function IntroSweep({ home, reduced }: { home: [number, number, number]; reduced: boolean }) {
  const { camera, gl } = useThree();
  const t0 = useRef<number | null>(null);
  const [live, setLive] = useState(!reduced);
  useEffect(() => {
    if (!live) return;
    const stop = () => setLive(false);
    gl.domElement.addEventListener('pointerdown', stop); gl.domElement.addEventListener('wheel', stop);
    return () => { gl.domElement.removeEventListener('pointerdown', stop); gl.domElement.removeEventListener('wheel', stop); };
  }, [gl, live]);
  useFrame(({ clock }) => {
    if (!live) return;
    if (t0.current === null) t0.current = clock.elapsedTime;
    const u = (clock.elapsedTime - t0.current) / INTRO_SECONDS;
    const p = introPose(Math.min(1, u), home);
    camera.position.set(p[0], p[1], p[2]);
    if (u >= 1) setLive(false);
  });
  return null;
}

/** Daylight for a local time: 0 from 20:00 to 06:00, rising to 1 at 13:00 and falling back. */
export function daylight(date: Date): number {
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 20 || h < 6) return 0;
  return Math.sin(((h - 6) / 14) * Math.PI);
}

const DAY_SKY = new THREE.Color('#8fd3ff'); const NIGHT_SKY = new THREE.Color('#0b1430');

/** Day/night cycle tied to the local clock: sky, fog and a fill light follow the hour. Checks the clock once a minute; restores the old background on unmount. */
export function RudyDayNight() {
  const scene = useThree((s) => s.scene);
  const light = useRef<THREE.HemisphereLight>(null);
  const last = useRef(-1);
  const sky = useMemo(() => new THREE.Color(), []);
  useEffect(() => {
    const prev = scene.background;
    return () => { scene.background = prev; };
  }, [scene]);
  useFrame(() => {
    const now = new Date(); const minute = now.getHours() * 60 + now.getMinutes();
    if (minute === last.current) return;
    last.current = minute;
    const d = daylight(now);
    sky.copy(NIGHT_SKY).lerp(DAY_SKY, d);
    scene.background = sky;
    if (scene.fog) scene.fog.color.copy(sky);
    if (light.current) light.current.intensity = 0.1 + d * 0.5;
  });
  return <hemisphereLight ref={light} args={['#ffffff', '#3a5a40', 0.1]} />;
}

/** One celebratory fountain of sparks where a mission just finished. Owns and disposes its geometry and material. */
export function RudyBurst({ at, reduced, onDone }: { at: [number, number, number]; reduced: boolean; onDone: () => void }) {
  const { geo, vel, pos } = useMemo(() => {
    const vel = new Float32Array(BURST_COUNT * 3); const col = new Float32Array(BURST_COUNT * 3);
    const palette = [new THREE.Color('#4be08a'), new THREE.Color('#ffd86b'), new THREE.Color('#9ff3ff')];
    for (let i = 0; i < BURST_COUNT; i++) {
      vel.set(burstVelocity(i, BURST_COUNT), i * 3);
      const c = palette[i % 3]; col.set([c.r, c.g, c.b], i * 3);
    }
    const pos = new Float32Array(BURST_COUNT * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return { geo, vel, pos };
  }, []);
  const mat = useRef<THREE.PointsMaterial>(null);
  const t0 = useRef<number | null>(null);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => { if (reduced) onDone(); }, [reduced, onDone]);
  useFrame(({ clock }) => {
    if (t0.current === null) t0.current = clock.elapsedTime;
    const t = clock.elapsedTime - t0.current;
    if (t > BURST_SECONDS) { onDone(); return; }
    fillBurst(pos, vel, t);
    (geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    if (mat.current) mat.current.opacity = Math.min(1, (BURST_SECONDS - t) * 1.6);
  });
  if (reduced) return null;
  return <points geometry={geo} position={at} frustumCulled={false}><pointsMaterial ref={mat} vertexColors size={0.42} sizeAttenuation transparent depthWrite={false} blending={THREE.AdditiveBlending} /></points>;
}
