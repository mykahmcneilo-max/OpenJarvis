// The Cloud Guardian (user 2026-12-15): an anime-inspired giant that stands for the big cloud model on the island.
// Original design: a silver-haired sky commander in a navy greatcoat and red scarf, riding a cumulus cloud and
// holding a glowing thought-orb. Anime look = cel shading (3-step toon ramp) + ink outlines (inverted hull) +
// big flat-shaded eyes. Built from primitives so it costs nothing and loads instantly.

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useFrame, useThree, type ThreeElements, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { Label } from './rudy-3d-kit';
import { GUARDIAN } from './town-plan';

const S = 2.1;        // figure units -> world (figure is ~11.5 units tall: ~24 world, the tallest thing in town)
const BASE_Y = 8;     // cloud hovers this high over the grass

// ---------------------------------------------------------------- shared materials (cel shading + ink)
const RAMP = (() => {
  const t = new THREE.DataTexture(new Uint8Array([140, 200, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  return t;
})();
const toon = (color: string, emissive = '#000000', ei = 0, side: THREE.Side = THREE.FrontSide) =>
  new THREE.MeshToonMaterial({ color, gradientMap: RAMP, emissive, emissiveIntensity: ei, side });
const flat = (color: string, extra: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color, ...extra });

const M = {
  skin: toon('#ffe6d6', '#ffb08f', 0.22),
  hair: toon('#eef2ff', '#a9bcff', 0.18),
  hairIn: toon('#e4e9ff', '#a9bcff', 0.15, THREE.DoubleSide),
  coat: toon('#26356a', '#0c1430', 0.2),
  coatIn: toon('#26356a', '#0c1430', 0.2, THREE.DoubleSide),
  pants: toon('#1b2238'),
  boot: toon('#2b2320'),
  gold: toon('#f2c14e', '#7a5200', 0.25),
  scarf: toon('#e0403a', '#5a0a08', 0.2),
  glove: toon('#f6f6f6', '#9aa6c8', 0.1),
  cloud: toon('#ffffff', '#cfdcff', 0.22),
  glow: flat('#7ff0ff'),
  orb: toon('#bff8ff', '#38e1ff', 1.5),
  wire: flat('#38e1ff', { wireframe: true, transparent: true, opacity: 0.75 }),
  aura: flat('#7fe9ff', { transparent: true, opacity: 0.16, depthWrite: false }),
  white: flat('#ffffff'),
  iris: flat('#2bbcff'),
  irisDeep: flat('#1560c8'),
  pupil: flat('#0c1f3c'),
  lash: flat('#1c1a2e'),
  blush: flat('#ff7d8a', { transparent: true, opacity: 0.4, depthWrite: false }),
  shadow: flat('#000000', { transparent: true, opacity: 0.16, depthWrite: false }),
  hit: new THREE.MeshBasicMaterial({ visible: false }),
};
const INK = new THREE.MeshBasicMaterial({ color: '#1c1a2e', side: THREE.BackSide });

// ---------------------------------------------------------------- shared geometry
const tail = new THREE.BoxGeometry(0.5, 1.05, 0.1); tail.translate(0, -0.5, 0);
const G = {
  sphere: new THREE.SphereGeometry(1, 32, 24),
  cone: new THREE.ConeGeometry(1, 1, 14),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 24),
  box: new THREE.BoxGeometry(1, 1, 1),
  disc: new THREE.CircleGeometry(1, 32),
  torso: new THREE.CapsuleGeometry(0.95, 1.2, 8, 24),
  leg: new THREE.CapsuleGeometry(0.34, 2.8, 6, 16),
  upper: new THREE.CapsuleGeometry(0.3, 1.2, 6, 16),
  fore: new THREE.CapsuleGeometry(0.27, 1.0, 6, 16),
  skirt: new THREE.CylinderGeometry(0.98, 1.8, 3.6, 28, 1, true, 0.42, Math.PI * 2 - 0.84),
  hairCap: new THREE.SphereGeometry(1.33, 32, 16, 0, Math.PI * 2, 0, 1.12),
  hairBack: new THREE.SphereGeometry(1.31, 32, 16, Math.PI, Math.PI, 0, 2.35),
  scarf: new THREE.TorusGeometry(0.66, 0.32, 12, 28),
  belt: new THREE.TorusGeometry(0.97, 0.12, 8, 36),
  cuff: new THREE.TorusGeometry(0.3, 0.08, 8, 20),
  halo: new THREE.TorusGeometry(2.1, 0.06, 8, 72),
  octa: new THREE.OctahedronGeometry(1, 0),
  ico: new THREE.IcosahedronGeometry(0.85, 1),
  tail,
};

// ---------------------------------------------------------------- a cel-shaded part with an ink outline
type GroupProps = ThreeElements['group'];
function P({ g, m, o = 1.06, shadow = true, ...rest }: { g: THREE.BufferGeometry; m: THREE.Material; o?: number; shadow?: boolean } & GroupProps) {
  return (
    <group {...rest}>
      <mesh geometry={g} material={m} castShadow={shadow} dispose={null} />
      {o > 0 && <mesh geometry={g} material={INK} scale={o} dispose={null} />}
    </group>
  );
}

const UP = new THREE.Vector3(0, 1, 0);
/** A hair spike rooted at `root` (head-local), pointing along `dir`. */
function spike(root: [number, number, number], dir: [number, number, number], h: number, r: number) {
  const d = new THREE.Vector3(...dir).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d);
  const c = new THREE.Vector3(...root).addScaledVector(d, h / 2);
  return { pos: c.toArray() as [number, number, number], rot: new THREE.Euler().setFromQuaternion(q).toArray().slice(0, 3) as [number, number, number], h, r };
}
const SPIKES = [
  // crown and back: swept up and back
  spike([0, 1.1, -0.3], [0, 1, -0.35], 1.7, 0.5),
  spike([0.55, 0.95, -0.35], [0.55, 0.9, -0.45], 1.6, 0.45),
  spike([-0.55, 0.95, -0.35], [-0.55, 0.9, -0.45], 1.6, 0.45),
  spike([0.95, 0.55, -0.45], [1, 0.45, -0.5], 1.4, 0.42),
  spike([-0.95, 0.55, -0.45], [-1, 0.45, -0.5], 1.4, 0.42),
  spike([0.35, 0.65, -0.95], [0.3, 0.55, -1], 1.6, 0.45),
  spike([-0.35, 0.65, -0.95], [-0.3, 0.55, -1], 1.6, 0.45),
  spike([0, 0.15, -1.2], [0, 0.1, -1], 1.5, 0.48),
  spike([0.75, -0.1, -0.95], [0.6, -0.25, -1], 1.3, 0.4),
  spike([-0.75, -0.1, -0.95], [-0.6, -0.25, -1], 1.3, 0.4),
  spike([0.2, 1.2, 0.35], [0.25, 1, 0.45], 1.3, 0.42),
  // bangs over the forehead and locks framing the face
  spike([-0.85, 0.85, 0.55], [-0.35, -1, 0.3], 1.0, 0.3),
  spike([-0.5, 1.0, 0.75], [-0.18, -1, 0.35], 1.05, 0.32),
  spike([-0.17, 1.05, 0.86], [-0.06, -1, 0.38], 1.2, 0.33),
  spike([0.17, 1.05, 0.86], [0.1, -1, 0.38], 0.95, 0.32),
  spike([0.5, 1.0, 0.75], [0.22, -1, 0.35], 1.1, 0.32),
  spike([0.85, 0.85, 0.55], [0.35, -1, 0.3], 0.95, 0.3),
  spike([1.05, 0.3, 0.45], [0.12, -1, 0.12], 1.6, 0.32),
  spike([-1.05, 0.3, 0.45], [-0.12, -1, 0.12], 1.6, 0.32),
];

const CLOUD: [number, number, number, number][] = [
  [0, -1.0, 0, 2.3], [2.1, -1.3, 0.5, 1.8], [-2.1, -1.2, 0.4, 1.9], [0.8, -1.4, -1.9, 1.8], [-1.2, -1.4, -1.7, 1.7],
  [3.6, -1.7, -0.5, 1.3], [-3.5, -1.7, -0.8, 1.3], [1.3, -1.6, 2.1, 1.4], [-1.4, -1.7, 2.0, 1.3], [0.2, -0.5, -1.0, 1.6],
  [2.6, -2.0, 1.9, 1.0], [-2.8, -2.1, 1.8, 1.0],
];

// ---------------------------------------------------------------- face
function Eye({ side, lid }: { side: 1 | -1; lid: (g: THREE.Group | null) => void }) {
  return (
    <group position={[side * 0.45, -0.13, 1.175]} rotation={[0.11, side * 0.37, 0]}>
      <group ref={lid}>
        <mesh geometry={G.disc} material={M.white} scale={[0.3, 0.38, 1]} />
        <mesh geometry={G.disc} material={M.irisDeep} scale={[0.235, 0.315, 1]} position={[0, -0.04, 0.003]} />
        <mesh geometry={G.disc} material={M.iris} scale={[0.19, 0.22, 1]} position={[0, -0.09, 0.005]} />
        <mesh geometry={G.disc} material={M.pupil} scale={[0.1, 0.15, 1]} position={[0, -0.03, 0.007]} />
        <mesh geometry={G.disc} material={M.white} scale={0.075} position={[side * -0.07, 0.09, 0.01]} />
        <mesh geometry={G.disc} material={M.white} scale={0.035} position={[side * 0.07, -0.17, 0.01]} />
      </group>
      <mesh geometry={G.box} material={M.lash} scale={[0.72, 0.1, 0.04]} position={[0, 0.36, 0.012]} rotation={[0, 0, side * 0.12]} />
      <mesh geometry={G.box} material={M.lash} scale={[0.2, 0.06, 0.04]} position={[side * 0.37, 0.29, 0.012]} rotation={[0, 0, side * 0.7]} />
    </group>
  );
}

// ---------------------------------------------------------------- arms
function Arm({ side, rot, elbow, children, armRef }: {
  side: 1 | -1; rot: [number, number, number]; elbow: [number, number, number]; children?: ReactNode;
  armRef?: RefObject<THREE.Group | null>;
}) {
  return (
    <group ref={armRef} position={[side * 1.25, 7.25, 0]} rotation={rot}>
      <P g={G.sphere} m={M.coat} scale={0.38} />
      <P g={G.upper} m={M.coat} position={[0, -0.85, 0]} />
      <group position={[0, -1.7, 0]} rotation={elbow}>
        <P g={G.sphere} m={M.coat} scale={0.3} o={0} />
        <P g={G.fore} m={M.coat} position={[0, -0.7, 0]} />
        <P g={G.cuff} m={M.gold} position={[0, -1.2, 0]} rotation={[Math.PI / 2, 0, 0]} />
        <P g={G.sphere} m={M.glove} position={[0, -1.52, 0]} scale={[0.3, 0.34, 0.3]} />
        <group position={[0, -2.25, 0]}>{children}</group>
      </group>
    </group>
  );
}

/** A scarf tail: three segments that wave in the wind. `reg(i, g)` hands each segment to the animation. */
function Tail({ at, base, first, reg }: { at: [number, number, number]; base: number; first: number; reg: (i: number, g: THREE.Group | null) => void }) {
  return (
    <group position={at} rotation={[0, base, 0]}>
      <group ref={(g) => reg(first, g)}>
        <P g={G.tail} m={M.scarf} o={1.08} />
        <group position={[0, -1.0, 0]} ref={(g) => reg(first + 1, g)}>
          <P g={G.tail} m={M.scarf} o={1.08} />
          <group position={[0, -1.0, 0]} ref={(g) => reg(first + 2, g)}>
            <P g={G.tail} m={M.scarf} o={1.08} scale={[1, 0.8, 1]} />
          </group>
        </group>
      </group>
    </group>
  );
}

// ---------------------------------------------------------------- the guardian
export function RudyCloudGuardian({ reduced, onPick }: { reduced: boolean; onPick?: () => void }) {
  const { gl } = useThree();
  const [hover, setHover] = useState(false);
  const body = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Group>(null);
  const orb = useRef<THREE.Group>(null);
  const raised = useRef<THREE.Group>(null);
  const sparks = useRef<THREE.Group>(null);
  const lids = useRef<THREE.Group[]>([]);
  const tails = useRef<THREE.Group[]>([]);
  useEffect(() => () => { gl.domElement.style.cursor = ''; }, [gl]);
  const reg = useCallback((i: number, g: THREE.Group | null) => { if (g) tails.current[i] = g; }, []);

  useFrame(({ clock }) => {
    if (reduced) return;
    const t = clock.elapsedTime;
    if (body.current) { body.current.position.y = BASE_Y + Math.sin(t * 0.7) * 0.7; body.current.rotation.z = Math.sin(t * 0.45) * 0.015; }
    if (head.current) { head.current.rotation.y = Math.sin(t * 0.35) * 0.12; head.current.rotation.z = Math.sin(t * 0.5) * 0.04; }
    if (halo.current) halo.current.rotation.z = t * 0.35;
    if (orb.current) { orb.current.rotation.y = t * 1.1; orb.current.rotation.x = t * 0.6; orb.current.scale.setScalar(1 + Math.sin(t * 2.4) * 0.06); }
    if (raised.current) raised.current.rotation.x = -2.2 + Math.sin(t * 0.8) * 0.06;
    if (sparks.current) sparks.current.rotation.y = t * 0.4;
    // Blink every ~4.5 s.
    const k = (t % 4.5) < 0.14 ? 0.08 : 1;
    for (const l of lids.current) if (l) l.scale.y = k;
    tails.current.forEach((seg, i) => {
      if (!seg) return;
      const n = i % 3; const which = i < 3 ? 0 : 1.7;
      seg.rotation.x = (n === 0 ? 0.95 : 0.22) + Math.sin(t * 2.6 - n * 0.9 + which) * (0.12 + n * 0.06);
      seg.rotation.z = Math.sin(t * 1.7 - n + which) * 0.08;
    });
  });

  return (
    <group position={[GUARDIAN.pos[0], 0, GUARDIAN.pos[1]]} rotation={[0, GUARDIAN.yaw, 0]}>
      <mesh geometry={G.disc} material={M.shadow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.12, 0]} scale={[8.5, 7, 1]} dispose={null} />
      {hover && <Label text="CLOUD GUARDIAN" sub="The big cloud brain · takes the hardest jobs" position={[0, BASE_Y + 13 * S, 0]} scale={[15, 3.6]} />}
      <group ref={body} position={[0, BASE_Y, 0]}>
        <group scale={S}>
          <mesh geometry={G.cyl} material={M.hit} position={[0, 4.5, 0]} scale={[3.4, 14, 3.4]} dispose={null}
            onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); setHover(true); gl.domElement.style.cursor = 'pointer'; }}
            onPointerOut={() => { setHover(false); gl.domElement.style.cursor = ''; }}
            onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onPick?.(); }} />

          {/* the cloud it rides */}
          {CLOUD.map(([x, y, z, r], i) => <P key={i} g={G.sphere} m={M.cloud} position={[x, y, z]} scale={[r, r * 0.62, r]} o={1.04} shadow={false} />)}
          <group ref={sparks}>
            {[0, 1, 2, 3, 4, 5].map((i) => {
              const a = (i / 6) * Math.PI * 2;
              return <mesh key={i} geometry={G.octa} material={M.glow} scale={0.14} position={[Math.sin(a) * 4.4, -0.6 + (i % 2) * 0.7, Math.cos(a) * 4.4]} dispose={null} />;
            })}
          </group>

          {/* legs and boots, half sunk in cloud */}
          {[-1, 1].map((s) => <group key={s}>
            <P g={G.leg} m={M.pants} position={[s * 0.42, 3.1, 0]} />
            <P g={G.cyl} m={M.boot} position={[s * 0.42, 0.85, 0]} scale={[0.4, 1.5, 0.4]} />
            <P g={G.sphere} m={M.boot} position={[s * 0.42, 0.25, 0.25]} scale={[0.38, 0.3, 0.55]} />
          </group>)}

          {/* greatcoat */}
          <P g={G.skirt} m={M.coatIn} o={0} position={[0, 3.85, 0]} scale={[1, 1, 0.85]} />
          <P g={G.torso} m={M.coat} position={[0, 6.35, 0]} scale={[1, 1, 0.78]} o={1.04} />
          <P g={G.belt} m={M.boot} position={[0, 5.6, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.8, 1]} o={0} />
          <P g={G.box} m={M.gold} position={[0, 5.6, 0.79]} scale={[0.36, 0.28, 0.08]} />
          {[-1, 1].map((s) => <group key={s}>
            <mesh geometry={G.box} material={M.gold} position={[s * 0.22, 6.55, 0.73]} scale={[0.07, 1.7, 0.05]} dispose={null} />
            {[6.95, 6.45, 5.98].map((y) => <mesh key={y} geometry={G.sphere} material={M.gold} position={[s * 0.42, y, 0.69]} scale={0.085} dispose={null} />)}
            <P g={G.sphere} m={M.gold} position={[s * 1.08, 7.42, 0]} scale={[0.55, 0.2, 0.48]} />
          </group>)}
          <mesh geometry={G.octa} material={M.glow} position={[-0.55, 7.0, 0.64]} scale={0.16} dispose={null} />

          {/* collar, scarf, neck */}
          <P g={G.cyl} m={M.skin} position={[0, 7.85, 0]} scale={[0.3, 0.6, 0.3]} o={0} />
          <P g={G.cyl} m={M.coat} position={[0, 7.55, 0]} scale={[0.62, 0.5, 0.55]} />
          <P g={G.scarf} m={M.scarf} position={[0, 7.75, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.85, 1]} />
          <Tail at={[0.28, 7.6, -0.55]} base={0.25} first={0} reg={reg} />
          <Tail at={[-0.15, 7.55, -0.58]} base={-0.2} first={3} reg={reg} />

          {/* arms: one relaxed, one raising the thought-orb */}
          <Arm side={-1} rot={[0.12, 0, -0.2]} elbow={[-0.3, 0, 0]} />
          <Arm side={1} rot={[-2.2, 0, 0.25]} elbow={[-0.45, 0, 0]} armRef={raised}>
            <group ref={orb}>
              <mesh geometry={G.sphere} material={M.orb} scale={0.55} dispose={null} />
              <mesh geometry={G.ico} material={M.wire} dispose={null} />
              <mesh geometry={G.sphere} material={M.aura} scale={1.05} dispose={null} />
            </group>
          </Arm>

          {/* head */}
          <group ref={head} position={[0, 8.75, 0]}>
            <P g={G.sphere} m={M.skin} scale={[1.25, 1.25, 1.2]} o={1.04} />
            <mesh geometry={G.cone} material={M.skin} position={[0, -1.05, 0.55]} rotation={[2.75, 0, 0]} scale={[0.5, 0.45, 0.35]} dispose={null} />
            <Eye side={1} lid={(g) => { if (g) lids.current[0] = g; }} />
            <Eye side={-1} lid={(g) => { if (g) lids.current[1] = g; }} />
            <mesh geometry={G.box} material={M.lash} position={[0.04, -0.66, 1.06]} rotation={[0.55, 0, -0.08]} scale={[0.22, 0.045, 0.03]} dispose={null} />
            {[-1, 1].map((s) => <mesh key={s} geometry={G.disc} material={M.blush} position={[s * 0.72, -0.4, 0.95]} rotation={[0.35, s * 0.65, 0]} scale={[0.2, 0.1, 1]} dispose={null} />)}
            <P g={G.hairCap} m={M.hairIn} position={[0, 0.08, -0.06]} o={0} />
            <P g={G.hairBack} m={M.hairIn} position={[0, 0.02, -0.05]} o={0} />
            {SPIKES.map((sp, i) => <P key={i} g={G.cone} m={M.hair} position={sp.pos} rotation={sp.rot} scale={[sp.r, sp.h, sp.r]} o={1.1} />)}
            {/* comms headset with an antenna */}
            {[-1, 1].map((s) => <group key={s}>
              <P g={G.cyl} m={M.coat} position={[s * 1.25, -0.05, 0]} rotation={[0, 0, Math.PI / 2]} scale={[0.36, 0.28, 0.36]} />
              <mesh geometry={G.disc} material={M.glow} position={[s * 1.4, -0.05, 0]} rotation={[0, s * Math.PI / 2, 0]} scale={0.2} dispose={null} />
            </group>)}
            <mesh geometry={G.cyl} material={M.gold} position={[1.34, 0.7, -0.15]} rotation={[0, 0, -0.12]} scale={[0.04, 1.1, 0.04]} dispose={null} />
            <mesh geometry={G.sphere} material={M.glow} position={[1.41, 1.27, -0.15]} scale={0.12} dispose={null} />
            {/* halo of light behind the head */}
            <group ref={halo} position={[0, 0.35, -1.55]}>
              <mesh geometry={G.halo} material={M.glow} dispose={null} />
              {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
                const a = (i / 8) * Math.PI * 2;
                return <mesh key={i} geometry={G.octa} material={M.glow} position={[Math.cos(a) * 2.1, Math.sin(a) * 2.1, 0]} scale={0.13} dispose={null} />;
              })}
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}
