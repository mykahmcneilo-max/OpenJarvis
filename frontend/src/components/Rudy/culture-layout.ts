import { shorePoint, type IslandKey } from './island-shape';
import type { Vec2 } from './world-layout';

// Each island's culture, built from plain primitives (box, cylinder, sphere, cone, pyramid) drawn as a handful of instanced
// meshes. Snow = Reliability (watchtowers, radar, lodges, generators), Forest = Research (wooden labs, observatory, treehouse
// lookouts, dish), Coast = Outreach (lighthouse, harbor huts, market stalls), Desert = Build (workshops, crane, scaffolding,
// warehouse, adobe), City = a mixed HQ skyline. Pure data, tested: every landmark stands on flat dry ground.

export type Shape = 'box' | 'cyl' | 'sph' | 'cone' | 'pyr';
export type Prim = { g: Shape; pos: [number, number, number]; size: [number, number, number]; color: string; tilt?: [number, number] };
export type WorldPrim = { g: Shape; pos: [number, number, number]; size: [number, number, number]; yaw: number; tilt: [number, number]; color: string };
export type Landmark = { id: string; island: IslandKey; kind: string; pos: Vec2; yaw: number };

const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, tilt?: [number, number]): Prim => ({ g: 'box', pos: [x, y, z], size: [w, h, d], color, tilt });
const cyl = (x: number, y: number, z: number, d: number, h: number, color: string, tilt?: [number, number]): Prim => ({ g: 'cyl', pos: [x, y, z], size: [d, h, d], color, tilt });
const sph = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, tilt?: [number, number]): Prim => ({ g: 'sph', pos: [x, y, z], size: [w, h, d], color, tilt });
/** A four-sided roof over a w x d footprint, base at y. */
const roof = (x: number, y: number, z: number, w: number, h: number, d: number, color: string): Prim => ({ g: 'pyr', pos: [x, y + h / 2, z], size: [w * 1.4142, h, d * 1.4142], color });
const cone = (x: number, y: number, z: number, d: number, h: number, color: string): Prim => ({ g: 'cone', pos: [x, y + h / 2, z], size: [d, h, d], color });

const WOOD = '#8a6238'; const DARK = '#5a4128'; const LEAF = '#3d6b33'; const WHITE = '#f1f3f5'; const ADOBE = '#d9b27c';
const legs = (w: number, h: number, c: string) => [-1, 1].flatMap((i) => [-1, 1].map((j) => box(i * w / 2, h / 2, j * w / 2, 0.45, h, 0.45, c)));

export const KINDS: Record<string, Prim[]> = {
  // Snow: Reliability
  watchtower: [...legs(3, 7, '#6d7580'), box(0, 7.2, 0, 4.4, 0.4, 4.4, '#4d555e'), box(0, 8.6, 0, 3.2, 2.4, 3.2, '#c9d3dc'), roof(0, 9.8, 0, 4.2, 2.2, 4.2, '#b0402f'), cyl(1.8, 11.5, 1.8, 0.2, 2.4, '#4d555e')],
  radar: [cyl(0, 1.2, 0, 4, 2.4, '#aab4be'), sph(0, 3.6, 0, 5, 4.6, 5, WHITE), cyl(0, 7.2, 0, 0.25, 3, '#4d555e'), box(0, 8.8, 0, 3.2, 0.25, 0.25, '#4d555e')],
  lodge: [box(0, 1.6, 0, 7, 3.2, 5, '#9a6b3f'), roof(0, 3.2, 0, 7.4, 2.8, 5.4, '#4a3b30'), box(2.2, 4.6, 1, 0.9, 2.4, 0.9, '#6b625a'), box(0, 1.1, 2.55, 1.4, 2.2, 0.15, DARK)],
  generator: [box(0, 1.3, 0, 5, 2.6, 3, '#e0a028'), cyl(-1.4, 3.8, 0, 0.9, 2.6, '#4d555e'), cyl(0.2, 3.5, 0, 0.9, 2, '#4d555e'), box(2.6, 0.8, 1.4, 1.6, 1.6, 1.6, '#4d555e'), box(0, 0.12, 0, 6.2, 0.24, 4.2, '#6d7580')],
  // Forest: Research
  woodlab: [box(0, 1.7, 0, 6, 3.4, 4.6, WOOD), roof(0, 3.4, 0, 6.4, 2.6, 5, LEAF), box(-1.6, 1.9, 2.35, 1.2, 1.2, 0.15, '#9fd8e8'), box(1.6, 1.9, 2.35, 1.2, 1.2, 0.15, '#9fd8e8'), cyl(2, 6.2, -1, 0.7, 2, '#6b625a')],
  observatory: [cyl(0, 2.2, 0, 5, 4.4, '#e9e4d6'), sph(0, 4.4, 0, 5.2, 4.2, 5.2, '#cfd8e0'), box(0, 5.2, 1.6, 0.9, 3.4, 1.8, '#2b3b52'), cyl(2.6, 0.7, 2.6, 1, 1.4, '#9a9484')],
  treehouse: [cyl(0, 3.5, 0, 1.5, 7, '#6b4a2b'), sph(0, 9.2, 0, 7, 5, 7, LEAF), box(0, 6, 0, 4.4, 0.35, 4.4, WOOD), box(0, 7.2, 0, 2.8, 2, 2.8, '#a8794a'), roof(0, 8.2, 0, 3.4, 1.6, 3.4, '#2f5a2a')],
  dish: [cyl(0, 1.8, 0, 0.5, 3.6, '#6d7580'), sph(0, 4.2, 0, 4.4, 1.3, 4.4, WHITE, [0.7, 0]), cyl(0, 4.8, 0, 0.18, 1.6, '#4d555e', [0.7, 0]), box(0, 0.4, 0, 3, 0.8, 3, '#9a9484')],
  // Coast: Outreach
  lighthouse: [cyl(0, 1.6, 0, 4.6, 3.2, '#f1f3f5'), cyl(0, 4.6, 0, 4, 2.8, '#d94a3d'), cyl(0, 7.2, 0, 3.5, 2.4, '#f1f3f5'), cyl(0, 9.4, 0, 3, 2, '#d94a3d'), cyl(0, 10.7, 0, 4.2, 0.4, '#4d555e'), sph(0, 11.8, 0, 2.2, 2.2, 2.2, '#ffe9a0'), cone(0, 12.9, 0, 3, 1.8, '#d94a3d')],
  market: [0, 1, 2].flatMap((i) => [box(i * 3.4 - 3.4, 0.6, 0, 2.8, 1.2, 1.6, WOOD), box(i * 3.4 - 3.4, 2.6, 0.2, 3.1, 0.15, 2.3, i % 2 ? '#d94a3d' : '#f1f3f5', [0.25, 0]), box(i * 3.4 - 3.4, 1.4, 0, 0.4, 0.4, 0.4, ['#f0b73a', '#4cbf6a', '#e07a3a'][i])]),
  harborhut: [box(0, 1.5, 0, 5, 3, 3.8, '#7aa0c0'), roof(0, 3, 0, 5.4, 2.2, 4.2, '#3a5f86'), box(0, 1, 1.95, 1.2, 2, 0.15, DARK), box(3.6, 0.5, 0, 1.6, 1, 1.6, WOOD)],
  dockhouse: [box(0, 0.2, 0, 6, 0.4, 3, '#a08560'), box(-1, 1.8, 0, 3, 2.8, 2.6, '#c9d3dc'), roof(-1, 3.2, 0, 3.4, 1.8, 3, '#b0402f'), cyl(2.2, 1.6, 0, 0.3, 3, '#4d555e')],
  // Desert: Build
  workshop: [box(0, 1.7, 0, 6.5, 3.4, 5, ADOBE), box(0, 3.5, 0, 7, 0.3, 5.5, '#b98c55'), box(0, 1.1, 2.55, 1.6, 2.2, 0.15, DARK), box(-2, 4.6, -1, 1, 1.8, 1, '#b98c55'), cyl(2.6, 0.9, 3, 1.4, 1.8, '#8a6a3a')],
  crane: [box(0, 0.6, 0, 3.4, 1.2, 3.4, '#6d7580'), box(0, 7, 0, 0.9, 14, 0.9, '#f0b73a'), box(0, 14.3, 3.4, 0.7, 0.7, 9, '#f0b73a'), box(0, 14.3, -3.2, 1.6, 1.4, 2.4, '#4d555e'), cyl(0, 11.4, 6.6, 0.12, 5.6, '#2b2b2b'), box(0, 8.4, 6.6, 0.9, 0.7, 0.9, '#d94a3d')],
  scaffold: [...legs(4, 8, '#8c8f94'), ...[2, 4.5, 7].map((y) => box(0, y, 0, 4.4, 0.2, 4.4, '#b08a4a')), box(0, 4, 2, 0.2, 9, 0.2, '#8c8f94', [0, 0.65]), box(2, 4, 0, 0.2, 9, 0.2, '#8c8f94', [0.65, 0]), box(0, 0.5, 4.4, 2, 1, 1.2, '#d94a3d')],
  warehouse: [box(0, 1.8, 0, 9, 3.6, 5.4, '#cfa86e'), cyl(0, 3.6, 0, 5.6, 9.4, '#9aa0a8', [0, Math.PI / 2]), box(-4.52, 1.2, 0, 0.15, 2.4, 3, DARK), box(5.8, 0.7, 1, 1.4, 1.4, 1.4, '#d94a3d')],
  adobe: [box(-2, 1.2, 0, 3.4, 2.4, 3.4, ADOBE), sph(-2, 2.4, 0, 3.2, 1.7, 3.2, '#c79a62'), box(2.4, 1, 0.4, 2.8, 2, 2.8, '#e0bd8a'), box(2.4, 2.1, 0.4, 3, 0.25, 3, '#b98c55'), cyl(0.2, 0.7, 3, 1.2, 1.4, '#8a6a3a')],
  // City: HQ skyline
  // Low-rise town blocks (the old skyline towers): a town hall, a shop row and a tenement, all under 7 tall.
  tower_a: [box(0, 2.2, 0, 7.5, 4.4, 5.6, '#e6dccb'), roof(0, 4.4, 0, 7.9, 2.4, 6, '#b0402f'), box(0, 5.6, 0, 1.9, 4.2, 1.9, '#d8cdb8'), roof(0, 7.7, 0, 2.2, 1.8, 2.2, '#3f5f86'), box(0, 1.1, 2.85, 1.6, 2.2, 0.15, '#5a4128'), box(-2.4, 2.6, 2.85, 1.1, 1.2, 0.1, '#9fd8e8'), box(2.4, 2.6, 2.85, 1.1, 1.2, 0.1, '#9fd8e8')],
  tower_b: [box(-2.6, 1.6, 0, 3.6, 3.2, 4.6, '#d9b27c'), roof(-2.6, 3.2, 0, 3.9, 1.8, 4.9, '#8c4a3a'), box(1.1, 1.9, 0, 3.6, 3.8, 4.6, '#c9d3dc'), roof(1.1, 3.8, 0, 3.9, 2, 4.9, '#3a5f86'), box(4.6, 1.4, 0, 3.2, 2.8, 4.6, '#e8c896'), roof(4.6, 2.8, 0, 3.5, 1.6, 4.9, '#b0402f'), box(-2.6, 0.9, 2.35, 1.2, 1.8, 0.1, '#f0b73a'), box(1.1, 0.9, 2.35, 1.2, 1.8, 0.1, '#d94a3d')],
  tower_c: [box(0, 2.6, 0, 6.2, 5.2, 4.8, '#cfc6b4'), roof(0, 5.2, 0, 6.6, 1.9, 5.2, '#6a7a8a'), box(-1.6, 3.1, 2.45, 1.0, 1.1, 0.1, '#ffe9a0'), box(1.6, 3.1, 2.45, 1.0, 1.1, 0.1, '#ffe9a0'), box(-1.6, 4.4, 2.45, 1.0, 1.1, 0.1, '#ffe9a0'), box(1.6, 4.4, 2.45, 1.0, 1.1, 0.1, '#ffe9a0'), box(0, 1, 2.45, 1.2, 2, 0.12, '#5a4128'), box(2, 6.6, -1, 0.7, 1.4, 0.7, '#6d6258')],
};

type Slot = { kind: string; angle: number; t: number };
export const SLOTS: Record<Exclude<IslandKey, 'city'>, Slot[]> = {
  snow: [{ kind: 'watchtower', angle: -Math.PI / 2, t: 0.78 }, { kind: 'radar', angle: -2.0, t: 0.7 }, { kind: 'lodge', angle: -2.6, t: 0.6 }, { kind: 'generator', angle: -1.1, t: 0.62 }, { kind: 'watchtower', angle: 2.6, t: 0.6 }],
  forest: [{ kind: 'observatory', angle: Math.PI, t: 0.6 }, { kind: 'treehouse', angle: 3.5, t: 0.78 }, { kind: 'dish', angle: 2.7, t: 0.62 }, { kind: 'woodlab', angle: 2.0, t: 0.5 }, { kind: 'treehouse', angle: 1.2, t: 0.6 }],
  coast: [{ kind: 'lighthouse', angle: 0.95, t: 0.8 }, { kind: 'market', angle: -0.45, t: 0.56 }, { kind: 'harborhut', angle: -0.95, t: 0.78 }, { kind: 'dockhouse', angle: -1.7, t: 0.55 }, { kind: 'market', angle: -2.4, t: 0.58 }],
  desert: [{ kind: 'crane', angle: Math.PI / 2, t: 0.78 }, { kind: 'warehouse', angle: 1.2, t: 0.6 }, { kind: 'scaffold', angle: 0.5, t: 0.62 }, { kind: 'workshop', angle: 0.95, t: 0.8 }, { kind: 'adobe', angle: -0.5, t: 0.58 }],
};
const SKYLINE = ['tower_a', 'tower_b', 'tower_c', 'tower_b', 'tower_a', 'tower_c', 'tower_a', 'tower_b'];
/** Skyline towers: two in each quarter between the bridge roads, ring radius 23. */
export const CITY_TOWER_R = 23;
export function cityTowers(): Landmark[] {
  return SKYLINE.map((kind, i) => {
    const a = Math.PI / 4 + Math.floor(i / 2) * (Math.PI / 2) + (i % 2 ? 0.24 : -0.24);
    return { id: `city-${i}`, island: 'city', kind, pos: [Math.cos(a) * CITY_TOWER_R, Math.sin(a) * CITY_TOWER_R] as Vec2, yaw: -a + Math.PI / 2 };
  });
}

export function landmarks(): Landmark[] {
  const out: Landmark[] = [...cityTowers()];
  (Object.keys(SLOTS) as (keyof typeof SLOTS)[]).forEach((island) => SLOTS[island].forEach((s, i) => {
    out.push({ id: `${island}-${i}`, island, kind: s.kind, pos: shorePoint(island, s.angle, s.t), yaw: -s.angle + Math.PI / 2 });
  }));
  return out;
}

/** A landmark's primitives placed in the world (yaw about Y around its position). */
export function landmarkPrims(l: Landmark): WorldPrim[] {
  const c = Math.cos(l.yaw); const s = Math.sin(l.yaw);
  return KINDS[l.kind].map((p) => ({
    g: p.g, size: p.size, color: p.color, yaw: l.yaw, tilt: p.tilt ?? [0, 0],
    pos: [l.pos[0] + p.pos[0] * c + p.pos[2] * s, p.pos[1], l.pos[1] - p.pos[0] * s + p.pos[2] * c],
  }));
}
