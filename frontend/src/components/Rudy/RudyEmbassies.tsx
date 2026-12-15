// Allied embassies and power plants for every model/tool, with supply lines sized by real token usage (prompt v3 AI visibility). Drafted by the free local agent.

import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { KayModel } from './RudyKayKit';
import { Label } from './rudy-3d-kit';
import { labelY, terrainHeightAt, useTopY } from './grounding-react';
import type { Embassy, EmbassyKind, SupplyLine } from './embassy-layout';

const LINE_COLOR: Record<EmbassyKind, string> = { claude: '#e8894a', codex: '#4fd1a5', local: '#7fb3ff', premium: '#c58cff', script: '#d7dde6' };
const PARTS: Record<EmbassyKind, [string, number, number, number][]> = {
  claude: [['basemodule_C', 0, 0, 0], ['lights', 1.9, 1.2, 0]],
  codex: [['basemodule_D', 0, 0, 0], ['lights', -1.9, 1.2, 0]],
  local: [['windturbine_tall', -1.4, 0, 0], ['solarpanel', 1.2, 0.4, 0.3], ['solarpanel', 1.2, -1.4, 0.3]],
  premium: [['cargodepot_A', 0, 0, 0]],
  script: [['structure_low', 0, 0, 0]],
};

function SupplyTube({ line, kind, reduced }: { line: SupplyLine; kind: EmbassyKind; reduced: boolean }) {
  const curve = useMemo(() => {
    const a = new THREE.Vector3(line.fromPos[0], 0.4, line.fromPos[1]);
    const b = new THREE.Vector3(line.toPos[0], 0.4, line.toPos[1]);
    const mid = a.clone().lerp(b, 0.5); mid.y = 1.2 + a.distanceTo(b) * 0.05;
    return new THREE.QuadraticBezierCurve3(a, mid, b);
  }, [line.fromPos, line.toPos]);
  const geo = useMemo(() => new THREE.TubeGeometry(curve, 48, line.width, 8, false), [curve, line.width]);
  useEffect(() => () => geo.dispose(), [geo]);
  const pulse = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => { if (!pulse.current) return; const t = reduced ? 0.5 : (clock.elapsedTime * 0.25 + line.id.length * 0.07) % 1; pulse.current.position.copy(curve.getPoint(t)); });
  return (<group>
    <mesh geometry={geo}><meshStandardMaterial color={LINE_COLOR[kind]} emissive={LINE_COLOR[kind]} emissiveIntensity={0.6} transparent opacity={0.65} /></mesh>
    <mesh ref={pulse}><sphereGeometry args={[line.width * 1.8 + 0.06, 12, 10]} /><meshBasicMaterial color="#ffffff" /></mesh>
  </group>);
}

function EmbassyView({ e, onHover }: { e: Embassy; onHover: (id: string | null) => void }) {
  const body = useRef<THREE.Group>(null);
  const top = useTopY(body, 4.2);
  return (
    <group position={[e.pos[0], terrainHeightAt(e.pos[0], e.pos[1]), e.pos[1]]} rotation={[0, -Math.atan2(e.pos[1], e.pos[0]) - Math.PI / 2, 0]}
      onPointerOver={(ev: ThreeEvent<PointerEvent>) => { ev.stopPropagation(); onHover(e.id); }} onPointerOut={() => onHover(null)}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}><ringGeometry args={[2.6, 2.85, 6]} /><meshBasicMaterial color={LINE_COLOR[e.kind]} transparent opacity={0.6} /></mesh>
      <group ref={body}><Suspense fallback={null}>{PARTS[e.kind].map(([n, x, z, r], i) => <KayModel key={i} url={`spacebase/${n}.gltf`} position={[x, 0, z]} rotation={r} scale={1.4} />)}</Suspense></group>
      <Label text={e.label} sub={`${e.engine} · ${e.tokens === null ? 'usage unreported' : `${e.tokens.toLocaleString()} tokens`}`} position={[0, labelY(top), 0]} scale={[3.4, 0.85]} />
    </group>
  );
}

export function RudyEmbassies({ embassies, lines, reduced, onHover }: { embassies: Embassy[]; lines: SupplyLine[]; reduced: boolean; onHover: (id: string | null) => void }) {
  const kindOf = new Map(embassies.map((e) => [e.id, e.kind]));
  return (<>
    {embassies.map((e) => <EmbassyView key={e.id} e={e} onHover={onHover} />)}
    {lines.map((l) => <SupplyTube key={l.id} line={l} kind={kindOf.get(l.from) ?? 'local'} reduced={reduced} />)}
  </>);
}
