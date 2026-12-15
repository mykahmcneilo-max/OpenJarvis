// Island culture (watchtowers, labs, lighthouse, cranes, skyline): every landmark primitive is one instance of five shared
// geometries, so the whole world's architecture costs five draw calls. Owns and disposes its geometries and material.

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { landmarkPrims, landmarks, type Shape, type WorldPrim } from './culture-layout';

const makeGeometry = (g: Shape): THREE.BufferGeometry => {
  switch (g) {
    case 'box': return new THREE.BoxGeometry(1, 1, 1);
    case 'cyl': return new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
    case 'sph': return new THREE.SphereGeometry(0.5, 20, 14);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 20);
    case 'pyr': return new THREE.ConeGeometry(0.5, 1, 4).rotateY(Math.PI / 4);
  }
};
const SHAPES: Shape[] = ['box', 'cyl', 'sph', 'cone', 'pyr'];

function Batch({ shape, prims, mat }: { shape: Shape; prims: WorldPrim[]; mat: THREE.Material }) {
  const geo = useMemo(() => makeGeometry(shape), [shape]);
  useEffect(() => () => geo.dispose(), [geo]);
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current; if (!mesh) return;
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const qt = new THREE.Quaternion(); const e = new THREE.Euler();
    const up = new THREE.Vector3(0, 1, 0); const p = new THREE.Vector3(); const sc = new THREE.Vector3(); const col = new THREE.Color();
    prims.forEach((b, i) => {
      q.setFromAxisAngle(up, b.yaw).multiply(qt.setFromEuler(e.set(b.tilt[0], 0, b.tilt[1])));
      mesh.setMatrixAt(i, m.compose(p.set(...b.pos), q, sc.set(...b.size)));
      mesh.setColorAt(i, col.set(b.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [prims]);
  return <instancedMesh ref={ref} args={[geo, mat, prims.length]} castShadow receiveShadow frustumCulled={false} />;
}

export function RudyCulture({ extra }: { extra?: WorldPrim[] }) {
  const prims = useMemo(() => [...landmarks().flatMap(landmarkPrims), ...(extra ?? [])], [extra]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, metalness: 0.05 }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  return <>{SHAPES.map((s) => <Batch key={s} shape={s} prims={prims.filter((p) => p.g === s)} mat={mat} />)}</>;
}
