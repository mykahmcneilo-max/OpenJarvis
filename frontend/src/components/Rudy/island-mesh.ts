import { profile, shoreRadius, type IslandKey, type IslandSpec } from './island-shape';

// Ground mesh for one island: a polar grid whose outer ring follows the island's shore line. Pure: returns plain arrays.
export const SEGMENTS = 160;
/** Ring radii as fractions of the shore radius: coarse inland, fine across the beach, then a shelf out under the water. */
export const RING_T = [0, 0.2, 0.4, 0.6, 0.76, 0.82, 0.86, 0.89, 0.92, 0.95, 0.975, 1, 1.02, 1.05, 1.12, 1.22, 1.32];

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
/** ground colour, beach colour, and where the beach starts (fraction of shore radius). */
export const PALETTE: Record<IslandKey, { ground: Rgb; sand: Rgb; beach: number }> = {
  city: { ground: hex('#9a9484'), sand: hex('#cdbf9c'), beach: 0.86 },
  forest: { ground: hex('#4a8a3c'), sand: hex('#c9bd8a'), beach: 0.9 },
  snow: { ground: hex('#f1f5fa'), sand: hex('#d9e6f2'), beach: 0.92 },
  coast: { ground: hex('#86b45c'), sand: hex('#ecdcaa'), beach: 0.8 },
  desert: { ground: hex('#dcae62'), sand: hex('#ebc982'), beach: 0.92 },
};
const WET: Rgb = hex('#7d7a5c');
const noise = (a: number, b: number) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };

export function islandGround(spec: IslandSpec): { positions: Float32Array; colors: Float32Array; indices: Uint32Array } {
  const rings = RING_T.length; const stride = SEGMENTS + 1;
  const positions = new Float32Array(rings * stride * 3); const colors = new Float32Array(rings * stride * 3);
  const pal = PALETTE[spec.id];
  for (let i = 0; i < rings; i++) {
    const t = RING_T[i];
    for (let j = 0; j <= SEGMENTS; j++) {
      const a = (j % SEGMENTS) / SEGMENTS * Math.PI * 2;
      const R = shoreRadius(spec, a) * t; const x = Math.cos(a) * R; const z = Math.sin(a) * R;
      const o = (i * stride + j) * 3;
      positions[o] = spec.center[0] + x; positions[o + 1] = profile(t); positions[o + 2] = spec.center[1] + z;
      const n = 0.9 + 0.2 * (noise(Math.floor((spec.center[0] + x) / 3), Math.floor((spec.center[1] + z) / 3)) * 0.6 + noise(Math.round(x), Math.round(z)) * 0.4);
      const k = Math.min(1, Math.max(0, (t - pal.beach) / 0.07)); // ground -> sand
      const w = Math.min(1, Math.max(0, (t - 1.0) / 0.05)); // sand -> wet shelf
      for (let c = 0; c < 3; c++) colors[o + c] = Math.min(1, ((pal.ground[c] * (1 - k) + pal.sand[c] * k) * (1 - w) + WET[c] * w) * n);
    }
  }
  const indices = new Uint32Array((rings - 1) * SEGMENTS * 6); let p = 0;
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < SEGMENTS; j++) {
    const a = i * stride + j; const b = a + 1; const c = a + stride; const d = c + 1;
    indices[p++] = a; indices[p++] = b; indices[p++] = c; indices[p++] = b; indices[p++] = d; indices[p++] = c;
  }
  return { positions, colors, indices };
}

/** Flat ribbon along the shore line between two fractions of the shore radius (foam). */
export function shoreRibbon(spec: IslandSpec, t0: number, t1: number, segs = SEGMENTS): { positions: Float32Array; indices: Uint32Array } {
  const positions = new Float32Array((segs + 1) * 2 * 3); const indices = new Uint32Array(segs * 6);
  for (let j = 0; j <= segs; j++) {
    const a = (j % segs) / segs * Math.PI * 2; const R = shoreRadius(spec, a);
    positions.set([Math.cos(a) * R * t0, 0, Math.sin(a) * R * t0, Math.cos(a) * R * t1, 0, Math.sin(a) * R * t1], j * 6);
  }
  for (let j = 0; j < segs; j++) { const a = j * 2; indices.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], j * 6); }
  return { positions, indices };
}
