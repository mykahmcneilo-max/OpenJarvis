// Organic island outlines. Each island is a seeded radial shape: radius = f(angle), built from a few low harmonics plus
// hand-placed bays and peninsulas, so every silhouette is its own. Everything here is pure and deterministic.

export type Vec2 = [number, number];
export type IslandKey = 'city' | 'coast' | 'desert' | 'forest' | 'snow';
/** A bay (negative amount) or peninsula (positive) as a fraction of the base radius, centred on `at` radians with spread `w`. */
export type Feature = { at: number; w: number; amt: number };
export type IslandSpec = { id: IslandKey; seed: number; radius: number; center: Vec2; features: Feature[]; phases: number[] };

export const ISLAND_SPACING = 115;
export const WATER_LEVEL = -0.4; // same as grounding.WATER_TOP (hex_water tile top, kept for the sea plane)
export const PLATEAU = 0.85; // fraction of the shore radius that stays flat; beyond it the ground slopes to the water line

const TAU = Math.PI * 2;
const AMPS = [0.05, 0.04, 0.025]; // harmonics 2, 3, 5

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const make = (id: IslandKey, seed: number, radius: number, axis: number | null, features: Feature[]): IslandSpec => {
  const r = rng(seed);
  return { id, seed, radius, center: axis === null ? [0, 0] : [Math.cos(axis) * ISLAND_SPACING, Math.sin(axis) * ISLAND_SPACING], features, phases: AMPS.map(() => r() * TAU) };
};
const P = Math.PI;
// Bridges leave the shore along the four axes (city: 0, pi/2, pi, -pi/2; each biome island: the opposite way), so features
// keep clear of those angles. Stations sit on the side perpendicular to each biome's axis (axis + pi/2), so bays avoid that sector.
export const ISLAND_SPECS: IslandSpec[] = [
  make('city', 11, 41, null, [{ at: P / 4, w: 0.3, amt: -0.12 }, { at: 0.75 * P, w: 0.28, amt: -0.1 }, { at: 1.25 * P, w: 0.3, amt: 0.14 }, { at: 1.75 * P, w: 0.3, amt: 0.12 }]),
  make('snow', 23, 38, -P / 2, [{ at: 3.1, w: 0.3, amt: -0.22 }, { at: -1.2, w: 0.25, amt: -0.14 }, { at: -P / 2, w: 0.25, amt: 0.28 }, { at: 2.3, w: 0.2, amt: 0.14 }]),
  make('forest', 37, 38, P, [{ at: P / 2, w: 0.3, amt: -0.22 }, { at: 2.3, w: 0.25, amt: -0.12 }, { at: P, w: 0.25, amt: 0.26 }, { at: 3.7, w: 0.2, amt: 0.14 }, { at: 0.9, w: 0.25, amt: -0.1 }]),
  make('coast', 53, 38, 0, [{ at: 0, w: 0.4, amt: -0.2 }, { at: 0.95, w: 0.22, amt: 0.2 }, { at: -0.95, w: 0.22, amt: 0.2 }, { at: -1.9, w: 0.3, amt: -0.14 }]),
  make('desert', 71, 38, P / 2, [{ at: 0, w: 0.3, amt: -0.2 }, { at: P / 2, w: 0.25, amt: 0.26 }, { at: -0.9, w: 0.25, amt: -0.12 }, { at: 0.9, w: 0.22, amt: 0.16 }, { at: P, w: 0.2, amt: 0.1 }]),
];
export const specOf = (id: IslandKey): IslandSpec => ISLAND_SPECS.find((s) => s.id === id)!;

const angDist = (a: number, b: number) => Math.abs(((a - b + P * 3) % TAU) - P);

/** Shore radius of an island at an angle (atan2 of z, x). Never less than 0.6 of its base radius. */
export function shoreRadius(spec: IslandSpec, angle: number): number {
  let k = 1;
  [2, 3, 5].forEach((h, i) => { k += AMPS[i] * Math.cos(h * angle + spec.phases[i]); });
  for (const f of spec.features) { const d = angDist(angle, f.at) / f.w; k += f.amt * Math.exp(-0.5 * d * d); }
  return spec.radius * Math.max(0.6, k);
}
/** The spec-by-id version used by callers that only know the seed-free shape contract: islandShape(id, angle). */
export const islandShape = (id: IslandKey, angle: number): number => shoreRadius(specOf(id), angle);

/** Normalised distance from an island's centre: 1 is exactly the shore line. */
export function shoreT(spec: IslandSpec, x: number, z: number): number {
  const dx = x - spec.center[0]; const dz = z - spec.center[1];
  return Math.hypot(dx, dz) / shoreRadius(spec, Math.atan2(dz, dx));
}

/** Smooth height profile by normalised radius: flat plateau, slope down to the water line at t = 1, then a shelf into the deep. */
export function profile(t: number): number {
  if (t <= PLATEAU) return 0;
  if (t <= 1) { const s = (t - PLATEAU) / (1 - PLATEAU); return WATER_LEVEL * s * s; }
  return Math.max(-3.2, WATER_LEVEL - (t - 1) * 7);
}

export function islandSpecAt(x: number, z: number): IslandSpec | null {
  for (const s of ISLAND_SPECS) {
    if (Math.hypot(x - s.center[0], z - s.center[1]) > s.radius * 1.5) continue;
    if (shoreT(s, x, z) < 1) return s;
  }
  return null;
}
export const isLand = (x: number, z: number): boolean => islandSpecAt(x, z) !== null;
/** Ground height under a point: 0 on the plateau, sloping to the beach, the water level over the sea. */
export function heightAt(x: number, z: number): number {
  const s = islandSpecAt(x, z);
  return s ? profile(shoreT(s, x, z)) : WATER_LEVEL;
}
/** A point on the shore side of an island at `angle`, `t` of the way from the centre to the water line. */
export function shorePoint(id: IslandKey, angle: number, t: number): Vec2 {
  const s = specOf(id); const r = shoreRadius(s, angle) * t;
  return [s.center[0] + Math.cos(angle) * r, s.center[1] + Math.sin(angle) * r];
}
