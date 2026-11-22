import type { Structure, Vec2 } from './world-layout';

// Four biomes around a central city (R7). Each biome owns real divisions, so a mission walks out of the city to the
// biome that owns it. Pure data: sector maths, station placement and city ring, all tested.

export type BiomeId = 'forest' | 'desert' | 'snow' | 'coast';
export type Biome = { id: BiomeId; title: string; purpose: string; sub: string; angle: number };

/** Angles are atan2(z, x): coast east (where the ships sail), desert toward the camera, forest west, mountains behind HQ. */
export const BIOMES: Record<BiomeId, Biome> = {
  forest: { id: 'forest', title: 'Forest', purpose: 'Research & Intel', sub: 'TikTok scout, scouts, product study', angle: Math.PI },
  desert: { id: 'desert', title: 'Desert', purpose: 'Build & Engineering', sub: 'Cody, night shift, app builds', angle: Math.PI / 2 },
  snow: { id: 'snow', title: 'Mountains', purpose: 'Reliability & Ops', sub: 'Keeping everything running', angle: -Math.PI / 2 },
  coast: { id: 'coast', title: 'Coast', purpose: 'Outreach & Long Missions', sub: 'Pipeline, school, ships at sea', angle: 0 },
};
export const BIOME_IDS = Object.keys(BIOMES) as BiomeId[];

const OWNER: Record<string, BiomeId> = {
  intelligence: 'forest', scouts: 'forest', pathfinders: 'forest', study: 'forest',
  appdev: 'desert', creative: 'desert', media: 'desert',
  reliability: 'snow', agentops: 'snow', redteam: 'snow', blueteam: 'snow',
  school: 'coast', finance: 'coast',
};
/** The biome that owns a division (unknown divisions join the coast: outreach and everything long-running). */
export const biomeOf = (departmentId: string): BiomeId => OWNER[departmentId] ?? 'coast';

export const CITY_RADIUS = 13;

const TAU = Math.PI * 2;
const angDiff = (a: number, b: number) => Math.abs(((a - b + Math.PI * 3) % TAU) - Math.PI);

/** The biome of a world point (null inside the city); `wobble` (-0.5..0.5) bends the borders so they look organic. */
export function biomeAt(x: number, z: number, wobble = 0): BiomeId | null {
  if (Math.hypot(x, z) < CITY_RADIUS) return null;
  const a = Math.atan2(z, x) + wobble * 0.5;
  return BIOME_IDS.reduce((best, id) => (angDiff(a, BIOMES[id].angle) < angDiff(a, BIOMES[best].angle) ? id : best));
}

/** HQ stays in the centre; every other station is placed in its biome sector, in up to three rings out from the city. */
export function placeStations(structures: Structure[]): Map<string, Vec2> {
  const out = new Map<string, Vec2>();
  const groups = new Map<BiomeId, Structure[]>();
  for (const s of structures) {
    if (s.kind === 'command') { out.set(s.id, [0, 0]); continue; }
    const b = biomeOf(s.id);
    groups.set(b, [...(groups.get(b) ?? []), s]);
  }
  for (const [b, list] of groups) {
    const rings = Math.min(3, list.length);
    const perRing = Math.ceil(list.length / rings);
    list.forEach((s, i) => {
      const ring = i % rings;
      const j = Math.floor(i / rings);
      const r = 30 + ring * 10;
      const step = Math.min(0.5, 1.2 / Math.max(1, perRing));
      const a = BIOMES[b].angle + (j - (perRing - 1) / 2) * step + (ring % 2 ? step / 2 : 0);
      out.set(s.id, [Math.cos(a) * r, Math.sin(a) * r]);
    });
  }
  return out;
}

export type CityBuilding = { id: string; pos: Vec2; rot: number; model: string; team: 'blue' | 'yellow' | 'green' | 'red' };
const MODELS = ['market', 'barracks', 'blacksmith', 'archeryrange', 'tower_A'];
const TEAMS = ['blue', 'yellow', 'blue', 'green', 'red'] as const;

/** Buildings in two rings round HQ, skipping the road corridors to each station so roads stay open. */
export function cityBuildings(stations: Vec2[]): CityBuilding[] {
  const roads = stations.filter((p) => p[0] !== 0 || p[1] !== 0).map((p) => Math.atan2(p[1], p[0]));
  const out: CityBuilding[] = [];
  [[10.5, 9], [16, 13]].forEach(([r, n], ring) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + ring * 0.2;
      if (roads.some((ra) => angDiff(a, ra) < 0.17 + 0.04 * ring)) continue;
      const k = (i * 3 + ring * 2) % MODELS.length;
      out.push({ id: `city-${ring}-${i}`, pos: [Math.cos(a) * r, Math.sin(a) * r], rot: -a + Math.PI / 2, model: MODELS[k], team: TEAMS[k] });
    }
  });
  return out;
}
