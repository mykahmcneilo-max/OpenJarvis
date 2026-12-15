// Military bases, vehicles and responders from CC0 Quaternius/Kenney models (public/rudy/military/LICENSE.md). Drafted by the free local agent.

import { useEffect, useMemo } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { KayModel, type Team } from './RudyKayKit';
import type { StructureKind } from './world-layout';
import { disposeClone } from './dispose-clone';
import { Sway } from './RudyAmbience';

const MIL = '/rudy/military/';
export type MilName = 'antenna' | 'barrier_large' | 'barrier_single' | 'business_man' | 'character_hazmat' | 'container_red' | 'guard_tower' | 'sack_trench' | 'sack_trench_small' | 'satellite_dish' | 'shipping_container' | 'silo' | 'storage_hut' | 'tank' | 'tent' | 'traffic_cone' | 'truck' | 'truck_armored' | 'water_tank_floor' | 'small_ship' | 'pier';

/** Scale a model so its largest side equals `size` and its base sits on y = 0. */
function fit(obj: THREE.Object3D, size: number) {
  const box = new THREE.Box3().setFromObject(obj); const dim = box.getSize(new THREE.Vector3());
  const k = size / Math.max(dim.x, dim.y, dim.z, 1e-6);
  obj.scale.multiplyScalar(k); obj.position.y -= box.min.y * k;
}

export function MilModel({ name, size, position = [0, 0, 0], rotation = 0, surfaceY = 0 }: { name: MilName; size: number; position?: [number, number, number]; rotation?: number; surfaceY?: number }) {
  const g = useLoader(GLTFLoader, `${MIL}${name}.glb`);
  const obj = useMemo(() => { const c = g.scene.clone(true); c.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.castShadow = true; m.receiveShadow = true;
      // Some CC0 exports carry near-black base colours that read as holes on the map; lift them to olive drab.
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat?.color && !mat.map && mat.color.getHSL({ h: 0, s: 0, l: 0 }).l < 0.06) { m.material = mat.clone(); (m.material as THREE.MeshStandardMaterial).color.set('#5d6b40'); }
    }); const holder = new THREE.Group(); holder.add(c); fit(c, size); return holder; }, [g.scene, size]);
  return <primitive object={obj} position={[position[0], position[1] + surfaceY, position[2]]} rotation={[0, rotation, 0]} />;
}

/** Animated model (tank, hazmat responder, business man). `clip` matches the end of an animation name, e.g. 'Tank_Forward', 'Walk', 'Idle'. */
export function MilAnimated({ name, clip, size }: { name: MilName; clip: string; size: number }) {
  const g = useLoader(GLTFLoader, `${MIL}${name}.glb`);
  const obj = useMemo(() => { const c = cloneSkinned(g.scene); c.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = true; }); const holder = new THREE.Group(); holder.add(c); fit(c, size); return holder; }, [g.scene, size]);
  const mixer = useMemo(() => new THREE.AnimationMixer(obj), [obj]);
  useEffect(() => { const a = g.animations.find((x) => x.name.endsWith(clip)) ?? g.animations.find((x) => x.name.endsWith('Idle')); if (!a) return; const act = mixer.clipAction(a); act.reset().fadeIn(0.2).play(); return () => { act.fadeOut(0.2); }; }, [clip, g.animations, mixer]);
  useEffect(() => () => { mixer.stopAllAction(); mixer.uncacheRoot(obj); disposeClone(obj); }, [mixer, obj]);
  useFrame((_, dt) => mixer.update(dt));
  return <primitive object={obj} />;
}

type Part = [MilName, number, number, number, number]; // name, size, x, z, rotation
export const BASE_LAYOUT: Record<StructureKind, Part[]> = {
  command: [['storage_hut', 6.2, 0, 0, 0], ['satellite_dish', 2.4, 2.4, -1.6, 0.6], ['antenna', 3.6, -2.2, -1.8, 0], ['sack_trench', 2.8, 0, 2.7, 0], ['barrier_large', 2.2, -2.6, 1.6, 0.9]],
  camp: [['tent', 2.6, -1.0, 0.3, 0.4], ['tent', 2.4, 1.2, -0.7, -0.3], ['antenna', 2.8, 1.7, 1.2, 0]],
  barracks: [['shipping_container', 3.4, 0, -0.9, 0], ['container_red', 3.4, 0, 0.9, 0], ['sack_trench_small', 1.9, 2.0, 0, 1.57]],
  workshop: [['storage_hut', 3.6, 0, -0.4, 0], ['truck', 2.4, 1.9, 1.5, 0.8]],
  depot: [['silo', 3.4, -0.9, 0, 0], ['water_tank_floor', 2.6, 1.2, 0.2, 0]],
  tower: [['guard_tower', 4.4, 0, 0, 0], ['sack_trench_small', 1.8, 1.4, 1.4, 0.8]],
  vault: [['container_red', 3.0, 0, 0, 0.3], ['barrier_single', 1.6, 1.7, 1.0, 0]],
};

// HQ: a modern command complex from CC0 KayKit Space Base modules (public/rudy/kaykit/LICENSE-spacebase.txt).
const HQ_PARTS: [string, number, number, number][] = [
  ['basemodule_A', 0, -0.6, 0], ['basemodule_B', 3.6, -0.6, 0], ['basemodule_garage', -3.6, -0.6, 0],
  ['landingpad_small', 0, 3.6, 0], ['cargo_A_stacked', 4.4, 3.2, 0.4], ['containers_B', -4.4, 3.4, 0],
];

const prefersReduced = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function MilitaryBase({ kind, team }: { kind: StructureKind; team: Team }) {
  const reduced = prefersReduced();
  if (kind === 'command') return (<>
    {HQ_PARTS.map(([n, x, z, r]) => <KayModel key={n} url={`spacebase/${n}.gltf`} position={[x, 0, z]} rotation={r} scale={1.65} />)}
    <MilModel name="satellite_dish" size={2.4} position={[-1.7, 2.4, -0.6]} rotation={0.6} />
    <MilModel name="antenna" size={3.4} position={[1.8, 2.4, -1.2]} />
    <Sway position={[-2.2, 0, 3.2]} reduced={reduced}><KayModel url={`props/flag_${team}.gltf`} scale={2} /></Sway>
  </>);
  return (<>
    {BASE_LAYOUT[kind].map(([name, size, x, z, rot], i) => <MilModel key={i} name={name} size={size} position={[x, 0, z]} rotation={rot} />)}
    <Sway position={[-1.9, 0, -1.9]} phase={kind.length} reduced={reduced}><KayModel url={`props/flag_${team}.gltf`} scale={2} /></Sway>
  </>);
}
