// CC0 KayKit models by Kay Lousberg (Medieval Hexagon, Adventurers); see public/rudy/kaykit/LICENSE-*.txt. Drafted by the free local agent.

import { useEffect, useMemo } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { disposeClone } from './dispose-clone';
import type { StructureKind } from './world-layout';
import type { AgentClip } from './RudyGlbAgent';
import { bboxMinY, groundOffset } from './grounding';

export type Team = 'blue' | 'red' | 'green' | 'yellow';
export const KAYKIT = '/rudy/kaykit/';
export const teamColor: Record<Team, string> = { blue: '#3f7fe0', red: '#e0484f', green: '#4cbf6a', yellow: '#f0c040' };
const buildingFor: Record<StructureKind, string> = { command: 'castle', camp: 'tower_A', barracks: 'barracks', workshop: 'blacksmith', depot: 'mine', tower: 'tower_catapult', vault: 'market' };
/** Division colour from the commanding officer: HQ blue, Cody.1 red, Cody.2 green, CEO yellow, other generals blue. */
export function teamFor(officer: string): Team {
  if (officer.startsWith('Cody.1')) return 'red';
  if (officer.startsWith('Cody.2')) return 'green';
  if (officer.startsWith('CEO')) return 'yellow';
  return 'blue';
}

function useStatic(url: string) {
  const g = useLoader(GLTFLoader, KAYKIT + url);
  return useMemo(() => {
    const c = g.scene.clone(true);
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    return c;
  }, [g.scene]);
}

/** `ground` (default) lifts the model by its own bounding box so its lowest point sits on `surfaceY`; position[1] is then height above that surface. */
export function KayModel({ url, position = [0, 0, 0], rotation = 0, scale = 1, ground = true, surfaceY = 0 }: { url: string; position?: [number, number, number]; rotation?: number; scale?: number; ground?: boolean; surfaceY?: number }) {
  const m = useStatic(url);
  const lift = useMemo(() => (ground ? groundOffset(bboxMinY(m), scale, surfaceY) : surfaceY), [m, scale, ground, surfaceY]);
  return <primitive object={m} position={[position[0], position[1] + lift, position[2]]} rotation={[0, rotation, 0]} scale={scale} />;
}

export function KayBuilding({ kind, team, scale = 2 }: { kind: StructureKind; team: Team; scale?: number }) {
  return (
    <>
      <KayModel url={`buildings/building_${buildingFor[kind]}_${team}.gltf`} scale={scale} />
      <KayModel url={`props/flag_${team}.gltf`} position={[0.85 * scale, 0, 0.55 * scale]} scale={scale} />
    </>
  );
}

const trooperClips: Record<AgentClip, string> = { idle: 'Idle', walk: 'Walking_A', work: 'Interact', wait: '2H_Melee_Idle', done: 'Cheer', alarm: 'Block' };

export function KayTrooper({ clip, team, scale = 0.8, variant = 'Knight' }: { clip: AgentClip; team: Team; scale?: number; variant?: 'Knight' | 'Barbarian' | 'Rogue' }) {
  const gltf = useLoader(GLTFLoader, `${KAYKIT}units/${variant}.glb`);
  const model = useMemo(() => {
    const c = cloneSkinned(gltf.scene);
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = true;
    });
    return c;
  }, [gltf.scene]);
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  useEffect(() => {
    const a = gltf.animations.find((x) => x.name === trooperClips[clip]) ?? gltf.animations.find((x) => x.name === 'Idle');
    if (!a) return;
    const act = mixer.clipAction(a);
    act.reset().fadeIn(0.25).play();
    return () => {
      act.fadeOut(0.25);
    };
  }, [clip, gltf.animations, mixer]);
  useEffect(() => () => { mixer.stopAllAction(); mixer.uncacheRoot(model); disposeClone(model); }, [mixer, model]);
  useFrame((_, dt) => mixer.update(dt));
  return (
    <group scale={scale}>
      <primitive object={model} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[0.42, 0.56, 24]} />
        <meshBasicMaterial color={teamColor[team]} />
      </mesh>
    </group>
  );
}
