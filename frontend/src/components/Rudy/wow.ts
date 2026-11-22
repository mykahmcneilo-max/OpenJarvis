// Pure helpers for the "wow" pass: intro camera sweep, per-tile colour variation, mission-finished bursts.

export const INTRO_SECONDS = 4.2;
export const BURST_SECONDS = 1.7;
export const BURST_COUNT = 36;

const ease = (u: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 3);

/** Camera position for the opening sweep: starts high, far and swung round the island, settles at `home` at u = 1. */
export function introPose(u: number, home: [number, number, number]): [number, number, number] {
  const k = 1 - ease(u);
  const ang = k * 1.5;
  const radial = 1 + k * 0.9;
  const [hx, hy, hz] = home;
  const c = Math.cos(ang); const s = Math.sin(ang);
  return [(hx * c + hz * s) * radial, hy * (1 + k * 0.8), (hz * c - hx * s) * radial];
}

function noise(a: number, b: number): number {
  const v = Math.sin(a * 91.7 + b * 233.3) * 43758.5453;
  return v - Math.floor(v);
}

/** Multiplier colour for a land tile: gentle grass hue/brightness variation, a sandy beach on the ring next to the sea. */
export function tileTint(q: number, r: number, edge: number, radius: number): [number, number, number] {
  const n = noise(q, r); const m = noise(r + 7, q - 3);
  if (edge >= radius - 1) return [1.22 + n * 0.1, 1.08 + n * 0.06, 0.78 + m * 0.08];
  const lush = 0.72 + n * 0.4;
  return [lush * (0.84 + m * 0.1), lush * (0.98 + (m - 0.5) * 0.1), lush * (0.9 + n * 0.1)];
}

/** Ids whose status just became done (and were known before): they earn a celebration. */
export function newlyDone(prev: ReadonlyMap<string, string>, now: { id: string; status: string }[]): string[] {
  return now.filter((u) => u.status === 'done' && prev.has(u.id) && prev.get(u.id) !== 'done').map((u) => u.id);
}

/** Launch velocity of particle i of n: a fountain spread round the vertical, deterministic. */
export function burstVelocity(i: number, n: number): [number, number, number] {
  const a = i * 2.399963; // golden angle
  const spread = 0.8 + ((i * 37) % 11) / 11 * 1.9;
  const up = 3.2 + ((i * 53) % 7) / 7 * 2.4;
  return [Math.cos(a) * spread * (0.6 + (i / n) * 0.6), up, Math.sin(a) * spread * (0.6 + (i / n) * 0.6)];
}

/** Writes particle positions at time t (seconds since the burst) into `out` (length 3n); no allocation. */
export function fillBurst(out: Float32Array, vel: Float32Array, t: number): void {
  const g = 7.5;
  for (let i = 0; i < out.length; i += 3) {
    out[i] = vel[i] * t;
    out[i + 1] = Math.max(0, vel[i + 1] * t - 0.5 * g * t * t) + 0.3;
    out[i + 2] = vel[i + 2] * t;
  }
}
