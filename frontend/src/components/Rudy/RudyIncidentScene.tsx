// Nonviolent incident scene for the battle map (from Sketch v3 - Field HQ): warning sign, smoke, cones, responders. Drafted by the free local agent.

import { Suspense, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { MilAnimated, MilModel } from './RudyMilitary';
import type { Hover } from './rudy-3d-kit';
import type { Incident } from './world-layout';

function Cone({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.28, 0]}>
        <coneGeometry args={[0.18, 0.56, 12]} />
        <meshStandardMaterial color="#ff7a1a" />
      </mesh>
      <mesh position={[0, 0.3, 0]}>
        <cylinderGeometry args={[0.12, 0.14, 0.08, 12]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0, 0.02, 0]}>
        <boxGeometry args={[0.42, 0.04, 0.42]} />
        <meshStandardMaterial color="#2b2b2b" />
      </mesh>
    </group>
  );
}

function WarningSign({ reduced }: { reduced: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ref.current && !reduced) {
      ref.current.position.y = 3.4 + Math.sin(clock.elapsedTime * 2.2) * 0.12;
    }
  });

  const shape = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.7);
    s.lineTo(0.62, -0.38);
    s.lineTo(-0.62, -0.38);
    s.lineTo(0, 0.7);
    return s;
  }, []);

  return (
    <group ref={ref} position={[0, 3.4, 0]}>
      <mesh>
        <shapeGeometry args={[shape]} />
        <meshBasicMaterial color="#ff3b4a" side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.06, 0.01]} scale={0.72}>
        <shapeGeometry args={[shape]} />
        <meshBasicMaterial color="#fff4f4" side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.12, 0.02]}>
        <boxGeometry args={[0.08, 0.36, 0.01]} />
        <meshBasicMaterial color="#d6202f" />
      </mesh>
      <mesh position={[0, -0.17, 0.02]}>
        <boxGeometry args={[0.08, 0.08, 0.01]} />
        <meshBasicMaterial color="#d6202f" />
      </mesh>
    </group>
  );
}

function Smoke({ reduced }: { reduced: boolean }) {
  const puffs = useRef<(THREE.Mesh | null)[]>([]);

  useFrame(({ clock }) => {
    puffs.current.forEach((m, i) => {
      if (!m) return;
      const t = reduced ? i / 7 : ((clock.elapsedTime * 0.25 + i / 7) % 1);
      m.position.set(Math.sin(i * 2.1 + t * 3) * 0.35, 0.8 + t * 4.2, Math.cos(i * 1.7) * 0.25);
      m.scale.setScalar(0.35 + t * 1.1);
      (m.material as THREE.MeshStandardMaterial).opacity = 0.55 * (1 - t);
    });
  });

  return (
    <group>
      {Array.from({ length: 7 }, (_, i) => (
        <mesh key={i} ref={(el) => { puffs.current[i] = el; }}>
          <sphereGeometry args={[0.5, 10, 8]} />
          <meshStandardMaterial color="#3d3a3a" transparent opacity={0.4} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

export function RudyIncidentScene({ inc, onHover, onPick, reduced }: { inc: Incident; onHover: (h: Hover) => void; onPick: () => void; reduced: boolean }) {
  const glow = useRef<THREE.PointLight>(null);

  useFrame(({ clock }) => {
    if (glow.current) {
      glow.current.intensity = reduced ? 10 : 7 + Math.abs(Math.sin(clock.elapsedTime * 3)) * 12;
    }
  });

  // Responders stand on the HQ side of the incident.
  const toHq = Math.atan2(-inc.pos[1], -inc.pos[0]);
  const r = (d: number, off: number): [number, number, number] => [Math.cos(toHq + off) * d, 0, Math.sin(toHq + off) * d];

  return (
    <group
      position={[inc.pos[0], 0, inc.pos[1]]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onHover({ kind: 'incident', id: inc.id });
      }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onPick();
      }}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[1.25, 1.4, 40]} />
        <meshBasicMaterial color="#ff4d5e" transparent opacity={0.85} />
      </mesh>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return <Suspense key={i} fallback={<Cone x={Math.cos(a) * 1.35} z={Math.sin(a) * 1.35} />}><MilModel name="traffic_cone" size={0.62} position={[Math.cos(a) * 1.35, 0, Math.sin(a) * 1.35]} /></Suspense>;
      })}
      <WarningSign reduced={reduced} />
      <Smoke reduced={reduced} />
      <pointLight ref={glow} position={[0, 1.2, 0]} color="#ff3045" intensity={10} distance={7} decay={1.6} />
      <Suspense fallback={null}>
        <group position={r(2.2, 0.35)} rotation={[0, -toHq + Math.PI / 2 + Math.PI, 0]}>
          <MilAnimated name="character_hazmat" clip={reduced ? 'Idle' : 'Interact'} size={1.7} />
        </group>
        <group position={r(2.4, -0.35)} rotation={[0, -toHq + Math.PI / 2 + Math.PI, 0]}>
          <MilAnimated name="character_hazmat" clip={reduced ? 'Idle' : 'Wave'} size={1.7} />
        </group>
      </Suspense>
    </group>
  );
}
