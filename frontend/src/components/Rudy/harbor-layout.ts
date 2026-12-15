import type { RudyMission } from '../../lib/rudy-feed';
import type { Vec2 } from './world-layout';
import { islandById } from './biome-layout';
import { shorePoint } from './island-shape';

// Harbor (prompt v3, Sketch v3 Harbor and Airfield): long-running missions put to sea off the east coast. A mission is
// long-running when it is still active and has not changed for LONG_RUNNING_SECONDS. Ships sit on the
// east coast so the default camera sees them; at most MAX_SHIPS, longest-running first. Pure.

export const LONG_RUNNING_SECONDS = 600;
export const MAX_SHIPS = 5;
export const SEA_RADIUS = 56; // off the east shore of the coast island
const COAST = islandById('coast').center;
/** The pier on the coast island's east shore. */
export const PIER_POS: Vec2 = shorePoint('coast', 0, 1.0);
export type Ship = { id: string; mission: RudyMission; pos: Vec2; heading: number; ageMin: number };

const ACTIVE = new Set(['working', 'waiting', 'reviewing']);

export function layoutHarbor(missions: RudyMission[], now: number): Ship[] {
  const long = missions
    .filter((m) => ACTIVE.has(m.status) && typeof m.updated === 'number' && now - m.updated >= LONG_RUNNING_SECONDS)
    .sort((a, b) => (a.updated ?? 0) - (b.updated ?? 0))
    .slice(0, MAX_SHIPS);
  return long.map((mission, i) => {
    const a = Math.PI * (-0.16 + (long.length === 1 ? 0.16 : (0.32 * i) / (long.length - 1)));
    return { id: mission.id, mission, pos: [COAST[0] + Math.cos(a) * SEA_RADIUS, COAST[1] + Math.sin(a) * SEA_RADIUS],
      heading: a + Math.PI / 2, ageMin: Math.floor((now - (mission.updated ?? now)) / 60) };
  });
}
