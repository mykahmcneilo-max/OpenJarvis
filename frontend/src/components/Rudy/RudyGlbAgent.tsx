import { disposeClone } from './dispose-clone';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

// CC0 "SWAT" by Quaternius (poly.pizza/m/Btfn3G5Xv4), rigged and animated. First draft written by the
// free local agent (aider + qwen2.5-coder:14b), corrected in review.

export type AgentClip = 'idle' | 'walk' | 'work' | 'wait' | 'done' | 'alarm';
export const AGENT_MODEL_URL = '/rudy/models/swat.glb';
export const OFFICER_MODEL_URL = '/rudy/models/character-soldier.glb';
/** Rank-and-file soldiers are the RUDY hero bot (~/.openjarvis/rudy/hero/build_hero_bot.py): screen face, olive helmet + NVG,
 *  armband in the unit/status tint. It is ~1.1 units tall; HERO_FIT matches the old SWAT height (1.85) so callers' scale is unchanged. */
export const HERO_MODEL_URL = '/rudy/models/hero/rudy-trooper.glb';
export const HERO_FIT = 1.67;
/** The GLB also has run, salute, talk and point. */
export const heroClips: Record<AgentClip, string> = { idle: 'idle', walk: 'walk', work: 'work', wait: 'wait', done: 'cheer', alarm: 'alarm' };

const officerClips: Record<AgentClip, string> = {
  idle: 'CharacterArmature|Idle',
  walk: 'CharacterArmature|Run',
  work: 'CharacterArmature|Yes',
  wait: 'CharacterArmature|Idle',
  done: 'CharacterArmature|Wave',
  alarm: 'CharacterArmature|No',
};

export function RudyGlbAgent({ clip, tint, scale = 0.5, officer = false, walkPace = 1 }: { clip: AgentClip; tint: string; scale?: number; officer?: boolean; walkPace?: number }) {
  const gltf = useLoader(GLTFLoader, officer ? OFFICER_MODEL_URL : HERO_MODEL_URL);
  const model = useMemo(() => {
    const c = cloneSkinned(gltf.scene);
    c.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = !officer;
      const m = (mesh.material as THREE.MeshStandardMaterial).clone();
      if (!officer) {
        if (m.name === 'RUDY_Armband') m.color = new THREE.Color(tint);
        if (m.name === 'RUDY_EyeGlow' || m.name === 'RUDY_NVGLens') m.emissiveIntensity = 2.2;
      } else if (officer && /main/i.test(m.name) && m.color) {
        m.color = m.color.clone().lerp(new THREE.Color('#d4a843'), 0.6);
      } else if (/main|cloth|body|suit/i.test(m.name) && m.color) {
        m.color = m.color.clone().lerp(new THREE.Color(tint), 0.35);
      }
      mesh.material = m;
    });
    return c;
  }, [gltf.scene, tint, officer]);
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  const current = useRef<THREE.AnimationAction | null>(null);

  useEffect(() => {
    const clipMap = officer ? officerClips : heroClips;
    const found = THREE.AnimationClip.findByName(gltf.animations, clipMap[clip]);
    if (!found) return;
    const next = mixer.clipAction(found);
    if (current.current === next) return;
    next.reset().fadeIn(0.25).play();
    current.current?.fadeOut(0.25);
    current.current = next;
  }, [clip, gltf.animations, mixer, officer]);

  useEffect(() => () => {
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    disposeClone(model, true); // each clone owns a Skeleton (bone texture) and its own materials
  }, [mixer, model]);

  useFrame((_, dt) => mixer.update(clip === 'walk' ? dt * walkPace : dt));
  // Rigged characters are authored with their feet at the origin (a skinned bounding box is unreliable), so the parent group sits them on the terrain.
  return <primitive object={model} scale={officer ? scale : scale * HERO_FIT} />;
}
