import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

// CC0 "SWAT" by Quaternius (poly.pizza/m/Btfn3G5Xv4), rigged and animated. First draft written by the
// free local agent (aider + qwen2.5-coder:14b), corrected in review.

export type AgentClip = 'idle' | 'walk' | 'work' | 'wait' | 'done' | 'alarm';
export const AGENT_MODEL_URL = '/rudy/models/swat.glb';

const clipNames: Record<AgentClip, string> = {
  idle: 'CharacterArmature|Idle',
  walk: 'CharacterArmature|Walk',
  work: 'CharacterArmature|Interact',
  wait: 'CharacterArmature|Idle_Neutral',
  done: 'CharacterArmature|Wave',
  alarm: 'CharacterArmature|Interact',
};

export function RudyGlbAgent({ clip, tint, scale = 0.5 }: { clip: AgentClip; tint: string; scale?: number }) {
  const gltf = useLoader(GLTFLoader, AGENT_MODEL_URL);
  const model = useMemo(() => {
    const c = cloneSkinned(gltf.scene);
    c.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      const m = (mesh.material as THREE.MeshStandardMaterial).clone();
      if (/main|cloth|body|suit/i.test(m.name) && m.color) m.color = m.color.clone().lerp(new THREE.Color(tint), 0.35);
      mesh.material = m;
    });
    return c;
  }, [gltf.scene, tint]);
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  const current = useRef<THREE.AnimationAction | null>(null);

  useEffect(() => {
    const found = THREE.AnimationClip.findByName(gltf.animations, clipNames[clip]);
    if (!found) return;
    const next = mixer.clipAction(found);
    if (current.current === next) return;
    next.reset().fadeIn(0.25).play();
    current.current?.fadeOut(0.25);
    current.current = next;
  }, [clip, gltf.animations, mixer]);

  useEffect(() => () => {
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
  }, [mixer, model]);

  useFrame((_, dt) => mixer.update(dt));
  return <primitive object={model} scale={scale} />;
}
