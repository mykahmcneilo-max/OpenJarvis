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

/** RUDY hero trooper (built by ~/.openjarvis/rudy/hero/build_hero_bot.py): black screen face, olive helmet + NVG, unit armband. */
export const HERO_TROOPER = '/rudy/models/hero/rudy-trooper.glb';
/** The hero GLB is ~1.1 units tall and KayKit units were ~2.45, so callers' `scale` keeps its meaning. */
export const HERO_SCALE = 2.1;
/** The GLB also carries run, salute, talk and point for scenes that want them. */
export const trooperClips: Record<AgentClip, string> = { idle: 'idle', walk: 'walk', work: 'work', wait: 'wait', done: 'cheer', alarm: 'alarm' };
const ONE_SHOT = new Set(['salute', 'point']);

/** `variant` is kept for old callers; every trooper is the RUDY hero bot, told apart by its team-coloured armband. */
export function KayTrooper({ clip, team, scale = 0.8 }: { clip: AgentClip; team: Team; scale?: number; variant?: 'Knight' | 'Barbarian' | 'Rogue' }) {
  const gltf = useLoader(GLTFLoader, HERO_TROOPER);
  const model = useMemo(() => {
    const c = cloneSkinned(gltf.scene);
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      const tint = (src: THREE.Material) => {
        const mat = (src as THREE.MeshStandardMaterial).clone();
        if (mat.name === 'RUDY_Armband') mat.color.set(teamColor[team]);
        if (mat.name === 'RUDY_EyeGlow' || mat.name === 'RUDY_NVGLens') mat.emissiveIntensity = 2.2;
        return mat;
      };
      m.material = Array.isArray(m.material) ? m.material.map(tint) : tint(m.material);
    });
    return c;
  }, [gltf.scene, team]);
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  useEffect(() => {
    const a = gltf.animations.find((x) => x.name === trooperClips[clip]) ?? gltf.animations.find((x) => x.name === 'idle');
    if (!a) return;
    const act = mixer.clipAction(a);
    const once = ONE_SHOT.has(a.name);
    act.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    act.clampWhenFinished = once;
    act.reset().fadeIn(0.25).play();
    return () => {
      act.fadeOut(0.25);
    };
  }, [clip, gltf.animations, mixer]);
  useEffect(() => () => { mixer.stopAllAction(); mixer.uncacheRoot(model); disposeClone(model); }, [mixer, model]);
  useFrame((_, dt) => mixer.update(dt));
  return (
    <group scale={scale}>
      <primitive object={model} scale={HERO_SCALE} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[0.42, 0.56, 24]} />
        <meshBasicMaterial color={teamColor[team]} />
      </mesh>
    </group>
  );
}
