// The four long bridges from the city island to the biome islands: one instanced draw for every box of every bridge.

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { BRIDGES } from './biome-layout';
import { bridgeParts } from './bridge-layout';

export function RudyBridges() {
  const parts = useMemo(() => BRIDGES.flatMap(bridgeParts), []);
  const geo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, metalness: 0.05 }), []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current; if (!mesh) return;
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3(); const sc = new THREE.Vector3(); const col = new THREE.Color();
    parts.forEach((b, i) => {
      mesh.setMatrixAt(i, m.compose(p.set(...b.pos), q.setFromAxisAngle(up, b.yaw), sc.set(...b.size)));
      mesh.setColorAt(i, col.set(b.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [parts]);
  return <instancedMesh ref={ref} args={[geo, mat, parts.length]} castShadow receiveShadow frustumCulled={false} />;
}
