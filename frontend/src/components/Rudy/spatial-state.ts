/** Spatial states (idea from BagIdea Office): where a bot stands says what it is doing.
 *  desk   - working: sits at its desk at its post, typing; it never leaves.
 *  wander - queued / waiting / idle: strolls slowly to nearby spots and pauses, always near its desk.
 *  still  - done / cancelled / officers: stands at its post. */
export type SpatialMode = 'desk' | 'wander' | 'still';

export function spatialMode(status: string, officer = false): SpatialMode {
  if (officer) return 'still';
  if (status === 'working' || status === 'running') return 'desk';
  if (status === 'done' || status === 'cancelled') return 'still';
  return 'wander';
}

/** Wander radius around the desk, in world units (a bot is about 3 units tall). */
export const WANDER_MIN = 2.5;
export const WANDER_MAX = 5.5;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/** The n-th stroll spot for a bot: deterministic, between WANDER_MIN and WANDER_MAX from its post, and on land
 *  (when `onLand` rejects every try it stays at the post). */
export function wanderPoint(post: [number, number], id: string, n: number, onLand: (x: number, z: number) => boolean = () => true): [number, number] {
  for (let tryI = 0; tryI < 6; tryI++) {
    const h = hash(`${id}:${n}:${tryI}`);
    const angle = ((h & 0xffff) / 0x10000) * Math.PI * 2;
    const r = WANDER_MIN + (((h >>> 16) & 0xffff) / 0x10000) * (WANDER_MAX - WANDER_MIN);
    const p: [number, number] = [post[0] + Math.cos(angle) * r, post[1] + Math.sin(angle) * r];
    if (onLand(p[0], p[1])) return p;
  }
  return [post[0], post[1]];
}

/** How long a wandering bot lingers at a spot before strolling on, in seconds (3-7, varied per bot and stop). */
export function lingerSeconds(id: string, n: number): number {
  return 3 + (hash(`${id}#${n}`) % 400) / 100;
}

/** Desk block spacing in world units: a desk is about 2.3 wide, so this leaves a walkway between neighbours. */
export const DESK_COL = 4.6;
export const DESK_ROW = 5.4;
/** First desk row's distance from the station it serves. */
export const DESK_FRONT = 10;

/** The i-th of n desks at a station: a tidy office block in front of the station (on the side `away` points to),
 *  every seat facing the station, like rows of desks facing the front of a room. */
export function deskSlot(station: [number, number], away: number, i: number, n: number): { pos: [number, number]; facing: number } {
  const cols = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n * 1.6))));
  const row = Math.floor(i / cols);
  const inRow = Math.min(cols, n - row * cols);
  const col = (i % cols) - (inRow - 1) / 2;
  const ax = Math.cos(away), az = Math.sin(away); // out from the station
  const sx = -az, sz = ax; // sideways along the row
  const d = DESK_FRONT + row * DESK_ROW;
  const pos: [number, number] = [station[0] + ax * d + sx * col * DESK_COL, station[1] + az * d + sz * col * DESK_COL];
  // three.js yaw that looks back toward the station: atan2(dx, dz) of the inward direction.
  return { pos, facing: Math.atan2(-ax, -az) };
}
