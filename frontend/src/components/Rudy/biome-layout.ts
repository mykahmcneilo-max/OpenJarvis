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

// Five separate hex islands: the city in the middle and one island per biome, with open sea between them.
// Each biome island is joined to the city by one long bridge. Island and bridge geometry is pure data, tested.
export const ISLAND_SPACING = 110;
export const CITY_HEX_R = 12;
export const BIOME_HEX_R = 11;
export type IslandId = 'city' | BiomeId;
export type Island = { id: IslandId; center: Vec2; hexR: number };
export const ISLANDS: Island[] = [
  { id: 'city', center: [0, 0], hexR: CITY_HEX_R },
  ...BIOME_IDS.map((id): Island => ({ id, center: [Math.cos(BIOMES[id].angle) * ISLAND_SPACING, Math.sin(BIOMES[id].angle) * ISLAND_SPACING], hexR: BIOME_HEX_R })),
];
export const islandById = (id: IslandId): Island => ISLANDS.find((i) => i.id === id)!;

/** The island whose centre is nearest a world point (hex-exact land tests live in grounding.islandAt). */
export function nearestIsland(x: number, z: number): Island {
  return ISLANDS.reduce((best, i) => (Math.hypot(x - i.center[0], z - i.center[1]) < Math.hypot(x - best.center[0], z - best.center[1]) ? i : best));
}

/** The biome of a world point (null inside the city island). */
export function biomeAt(x: number, z: number): BiomeId | null {
  const i = nearestIsland(x, z);
  return i.id === 'city' ? null : i.id;
}

export type Vec2Pair = [Vec2, Vec2];
export const DECK_Y = 0.25;
const CITY_REACH = 30; // how far from the city centre a bridge starts (well inside the land)
const BIOME_REACH = 26; // how far short of the biome centre it lands
export type Bridge = { biome: BiomeId; a: Vec2; b: Vec2; length: number; angle: number };
/** One bridge per biome, straight out from the city centre along the biome's axis. */
export const BRIDGES: Bridge[] = BIOME_IDS.map((biome) => {
  const ang = BIOMES[biome].angle; const c = Math.cos(ang); const s = Math.sin(ang);
  const a: Vec2 = [c * CITY_REACH, s * CITY_REACH]; const b: Vec2 = [c * (ISLAND_SPACING - BIOME_REACH), s * (ISLAND_SPACING - BIOME_REACH)];
  return { biome, a, b, length: ISLAND_SPACING - BIOME_REACH - CITY_REACH, angle: ang };
});
export const bridgeOf = (biome: BiomeId): Bridge => BRIDGES.find((b) => b.biome === biome)!;

/** HQ stays in the centre; every other station sits on its biome's island, in up to three rings out from the hub, on the
 *  side away from the bridge and the shore road. */
export function placeStations(structures: Structure[]): Map<string, Vec2> {
  const out = new Map<string, Vec2>();
  const groups = new Map<BiomeId, Structure[]>();
  for (const s of structures) {
    if (s.kind === 'command') { out.set(s.id, [0, 0]); continue; }
    const b = biomeOf(s.id);
    groups.set(b, [...(groups.get(b) ?? []), s]);
  }
  for (const [b, list] of groups) {
    const [cx, cz] = islandById(b).center;
    const rings = Math.min(3, list.length);
    const perRing = Math.ceil(list.length / rings);
    list.forEach((s, i) => {
      const ring = i % rings;
      const j = Math.floor(i / rings);
      const r = 9 + ring * 8;
      const step = Math.min(1.1, 1.8 / Math.max(1, perRing));
      const a = BIOMES[b].angle + Math.PI / 2 + (j - (perRing - 1) / 2) * step + (ring % 2 ? step / 2 : 0);
      out.set(s.id, [cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    });
  }
  return out;
}

export type Route = { pts: Vec2[]; cum: number[]; total: number; bridgeFrom: number; bridgeTo: number };
/** The road a convoy takes from HQ to a station: on the city island straight out, over the bridge, then across the biome island. */
export function routeTo(pos: Vec2): Vec2[] {
  const isl = nearestIsland(pos[0], pos[1]);
  if (isl.id === 'city') return [[0, 0], pos];
  const br = bridgeOf(isl.id);
  return [[0, 0], br.a, br.b, isl.center, pos];
}
export function makeRoute(pts: Vec2[]): Route {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const crosses = pts.length >= 4;
  return { pts, cum, total: cum[cum.length - 1], bridgeFrom: crosses ? cum[1] : -1, bridgeTo: crosses ? cum[2] : -1 };
}
/** Writes [x, z, dirX, dirZ] at distance `d` along the route into `out` (no allocation). */
export function pointAlong(route: Route, d: number, out: number[]): number[] {
  const { pts, cum } = route;
  const t = Math.min(route.total, Math.max(0, d));
  let i = 1;
  while (i < pts.length - 1 && cum[i] < t) i++;
  const [ax, az] = pts[i - 1]; const [bx, bz] = pts[i];
  const len = cum[i] - cum[i - 1] || 1; const u = (t - cum[i - 1]) / len;
  out[0] = ax + (bx - ax) * u; out[1] = az + (bz - az) * u; out[2] = (bx - ax) / len; out[3] = (bz - az) / len;
  return out;
}
/** Height a walker stands at: ramps up onto the bridge deck over 3 units and back down, 0 elsewhere. */
export function deckLift(route: Route, d: number): number {
  if (route.bridgeFrom < 0) return 0;
  const k = Math.min(d - (route.bridgeFrom - 3), route.bridgeTo + 3 - d) / 3;
  return DECK_Y * Math.min(1, Math.max(0, k));
}

export type CityBuilding = { id: string; pos: Vec2; rot: number; model: string; team: 'blue' | 'yellow' | 'green' | 'red' };
const MODELS = ['market', 'barracks', 'blacksmith', 'archeryrange', 'tower_A'];
const TEAMS = ['blue', 'yellow', 'blue', 'green', 'red'] as const;

/** Buildings in rings round HQ, skipping the four road corridors out to the bridges so the roads stay open. */
export function cityBuildings(): CityBuilding[] {
  const roads = BIOME_IDS.map((id) => BIOMES[id].angle);
  const out: CityBuilding[] = [];
  [[10.5, 9], [16, 13], [22, 17]].forEach(([r, n], ring) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + ring * 0.2;
      if (roads.some((ra) => angDiff(a, ra) < 0.17 + 0.04 * ring)) continue;
      const k = (i * 3 + ring * 2) % MODELS.length;
      out.push({ id: `city-${ring}-${i}`, pos: [Math.cos(a) * r, Math.sin(a) * r], rot: -a + Math.PI / 2, model: MODELS[k], team: TEAMS[k] });
    }
  });
  return out;
}
