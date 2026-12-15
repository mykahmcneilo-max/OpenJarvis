import { ISLAND_SPECS, isLand, shoreRadius, shoreT, type IslandKey, type IslandSpec } from './island-shape';
import type { WorldPrim } from './culture-layout';
import type { Vec2 } from './world-layout';

// The towns: every island gets ring streets, spoke streets and rows of houses along them, so each island reads as a lived-in
// town instead of a few scattered landmarks. Pure data (deterministic, tested): houses stay on flat dry ground, off the
// stations, landmarks and the walking routes, and the streets double as the loops the town workers walk.

export type Street = { island: IslandKey; pts: Vec2[]; closed: boolean };
export type Town = { prims: WorldPrim[]; houses: Vec2[]; streets: Street[]; keepClear: [number, number, number][] };

const TAU = Math.PI * 2;
const ROAD_W = 2.4;
const FLAT = 0.78; // houses and streets stay inside this share of the shore radius (the plateau is 0.85)

const PALETTE: Record<IslandKey, { walls: string[]; roofs: string[]; road: string }> = {
  city: { walls: ['#e8e1d2', '#d9d2c4', '#cfc6b4', '#e9ddc3'], roofs: ['#b0402f', '#8c4a3a', '#3f5f86', '#6a7a8a'], road: '#9c9689' },
  forest: { walls: ['#a8794a', '#b98d5c', '#8f6a42', '#c49a68'], roofs: ['#4f7a3c', '#6b5a36', '#7a4a2d', '#3d6b33'], road: '#b7a37c' },
  desert: { walls: ['#e0b980', '#d5a96e', '#e8c896', '#cf9f66'], roofs: ['#b5693a', '#a05a30', '#c47a45', '#8a4d2a'], road: '#cdb68a' },
  snow: { walls: ['#e7edf2', '#d4dde6', '#c9d4df', '#f1f4f7'], roofs: ['#a6b6c6', '#7e92a8', '#b0402f', '#5f7690'], road: '#b8c3cd' },
  coast: { walls: ['#f3ecdd', '#e6dcc6', '#f0e2c4', '#dfe9ee'], roofs: ['#2f6f9a', '#c5503c', '#3f8fb4', '#e0a23a'], road: '#c8b78d' },
};

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const dist2 = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0]; const dz = b[1] - a[1]; const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dz * t));
}

const ringPoint = (spec: IslandSpec, f: number, a: number): Vec2 => {
  const r = shoreRadius(spec, a) * f;
  return [spec.center[0] + Math.cos(a) * r, spec.center[1] + Math.sin(a) * r];
};

/** Ring street fractions per island (share of the shore radius) and how many spokes leave the hub. */
const RINGS: Record<IslandKey, number[]> = { city: [0.76], forest: [0.26, 0.42, 0.58, 0.74], desert: [0.26, 0.42, 0.58, 0.74], snow: [0.26, 0.42, 0.58, 0.74], coast: [0.26, 0.42, 0.58, 0.74] };

/** Everything a town needs to avoid. `stations` are hub stations (units walk centre -> station), `avoid` any other fixed spots. */
export function buildTowns(stations: Vec2[], landmarkPos: Vec2[], avoid: Vec2[] = []): Town {
  const prims: WorldPrim[] = []; const houses: Vec2[] = []; const streets: Street[] = []; const keepClear: [number, number, number][] = [];
  const road = (spec: IslandSpec, a: Vec2, b: Vec2, color: string) => {
    const len = dist2(a, b);
    prims.push({ g: 'box', pos: [(a[0] + b[0]) / 2, 0.07, (a[1] + b[1]) / 2], size: [ROAD_W, 0.14, len + 0.35], yaw: Math.atan2(b[0] - a[0], b[1] - a[1]), tilt: [0, 0], color });
    keepClear.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ROAD_W * 0.9 + len / 2]);
    void spec;
  };

  ISLAND_SPECS.forEach((spec, si) => {
    const pal = PALETTE[spec.id]; const rand = rng(1000 + si * 77 + spec.seed);
    const centre = spec.center;
    const here = (p: Vec2) => dist2(p, centre) < spec.radius * 1.4;
    const blocked = [...stations.filter(here).map((s) => [s, 7.5] as const), ...landmarkPos.filter(here).map((l) => [l, 9] as const), ...avoid.filter(here).map((l) => [l, 4.5] as const)];
    const clearOf = (p: Vec2, pad: number) => blocked.every(([q, r]) => dist2(p, q) > r + pad);
    const onWalk = (p: Vec2) => stations.some((s) => here(s) && distToSegment(p, centre, s) < 3.4);
    const ground = (p: Vec2) => isLand(p[0], p[1]) && shoreT(spec, p[0], p[1]) <= FLAT;
    const placed: Vec2[] = [];

    // Spokes (hub -> shore) along the four axes: the bridge axis is the main street.
    const axis = Math.atan2(-centre[1], -centre[0]);
    const spokeAngles = spec.id === 'city' ? [0, Math.PI / 2, Math.PI, -Math.PI / 2] : [axis, axis + Math.PI / 2, axis + Math.PI, axis - Math.PI / 2];
    for (const a of spokeAngles) {
      const pts: Vec2[] = []; for (let k = 0; k <= 8; k++) pts.push(ringPoint(spec, 0.08 + (FLAT - 0.1) * (k / 8), a));
      for (let k = 1; k < pts.length; k++) road(spec, pts[k - 1], pts[k], pal.road);
      streets.push({ island: spec.id, pts, closed: false });
    }
    // Ring streets with houses on both sides.
    RINGS[spec.id].forEach((f, ri) => {
      const n = Math.max(24, Math.round((TAU * spec.radius * f) / 3));
      const pts: Vec2[] = []; for (let k = 0; k < n; k++) pts.push(ringPoint(spec, f, (k / n) * TAU));
      for (let k = 0; k < n; k++) road(spec, pts[k], pts[(k + 1) % n], pal.road);
      streets.push({ island: spec.id, pts: [...pts, pts[0]], closed: true });
      const step = 4.1;
      let acc = 0;
      for (let k = 0; k < n; k++) {
        const a = pts[k]; const b = pts[(k + 1) % n];
        const seg = dist2(a, b); acc += seg;
        if (acc < step) continue;
        acc = 0;
        const dir = [(b[0] - a[0]) / seg, (b[1] - a[1]) / seg];
        const nrm = [-dir[1], dir[0]];
        for (const side of [-1, 1]) {
          const w = 3.6 + rand() * 1.6; const d = 3.2 + rand() * 1.2; const h = 2.6 + rand() * 1.4 + (spec.id === 'city' ? 0.6 : 0);
          const off = ROAD_W / 2 + 0.7 + d / 2;
          const c: Vec2 = [a[0] + nrm[0] * side * off, a[1] + nrm[1] * side * off];
          if (!ground(c) || !clearOf(c, 1.5) || onWalk(c)) continue;
          if (placed.some((p) => dist2(p, c) < 4.0)) continue;
          placed.push(c); houses.push(c);
          const yaw = Math.atan2(-nrm[0] * side, -nrm[1] * side); // front door toward the street
          const wall = pal.walls[Math.floor(rand() * pal.walls.length)]; const rf = pal.roofs[Math.floor(rand() * pal.roofs.length)];
          const cs = Math.cos(yaw); const sn = Math.sin(yaw);
          prims.push({ g: 'box', pos: [c[0], h / 2, c[1]], size: [w, h, d], yaw, tilt: [0, 0], color: wall });
          prims.push({ g: 'pyr', pos: [c[0], h + 0.95, c[1]], size: [w * 1.4142 * 1.06, 1.9, d * 1.4142 * 1.1], yaw, tilt: [0, 0], color: rf });
          // door on the street side and a chimney on some roofs
          prims.push({ g: 'box', pos: [c[0] + sn * (d / 2 + 0.02), 0.85, c[1] + cs * (d / 2 + 0.02)], size: [0.9, 1.7, 0.12], yaw, tilt: [0, 0], color: '#5a4128' });
          if (rand() < 0.45) prims.push({ g: 'box', pos: [c[0] - cs * w * 0.25 - sn * 0.4, h + 1.5, c[1] + sn * w * 0.25 - cs * 0.4], size: [0.55, 1.3, 0.55], yaw, tilt: [0, 0], color: '#6d6258' });
          keepClear.push([c[0], c[1], Math.max(w, d) * 0.75 + 0.8]);
        }
      }
      void ri;
    });
  });
  return { prims, houses, streets, keepClear };
}
