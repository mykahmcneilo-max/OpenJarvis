import type { RudyMission } from '../../lib/rudy-feed';
import { departmentId } from './floor-layout';

// RUDY Town (2026-12-15): one walkable town replaces the islands. Command HQ stands in the middle of a plaza,
// nine function buildings ring it facing in, and a road graph (ring road + spokes + door paths) joins every door.
// Bots path-walk that graph between the buildings their mission sends them to. Pure data so it can be tested.

export type V2 = [number, number];
export type BuildingId = 'hq' | 'intel' | 'academy' | 'workshop' | 'studio' | 'power' | 'security' | 'vault' | 'barracks' | 'mess';

export type BuildingSpec = {
  id: BuildingId; name: string; job: string; blurb: string; accent: string;
  /** Departments whose missions are worked here. */
  departments: string[];
  /** Door point in the model's own frame (front = +z), metres from the footprint centre. */
  door: V2; height: number;
};

export const BUILDINGS: Record<BuildingId, BuildingSpec> = {
  hq: { id: 'hq', name: 'Command HQ', job: 'Missions start and get signed off', accent: '#ffc94d', departments: ['hq'], door: [0, 7.7], height: 18,
    blurb: 'New missions are briefed on the plaza; finished work comes back here for review.' },
  intel: { id: 'intel', name: 'Radar Station', job: 'Research & scouting', accent: '#38e1ff', departments: ['intelligence', 'scouts', 'pathfinders'], door: [0, 6.8], height: 14,
    blurb: 'Intelligence, Scouts and Pathfinders search the web and bring back findings.' },
  academy: { id: 'academy', name: 'Academy', job: 'School & product study', accent: '#5b8cff', departments: ['school', 'study'], door: [0, 3.6], height: 11,
    blurb: 'Coursework help, study notes and product research happen in the classrooms.' },
  workshop: { id: 'workshop', name: 'Workshop', job: 'Builds the app', accent: '#ff8a3c', departments: ['appdev'], door: [0, 5.3], height: 11,
    blurb: 'App Dev & UI bots write and test code on the factory floor.' },
  studio: { id: 'studio', name: 'Broadcast Studio', job: 'Creative & media', accent: '#e85ac8', departments: ['creative', 'media'], door: [0, 4.1], height: 15,
    blurb: 'Creative and Media bots make videos, posts and designs here.' },
  power: { id: 'power', name: 'Power Plant', job: 'Keeps systems running', accent: '#4be08a', departments: ['reliability', 'agentops'], door: [-3, 3.6], height: 12,
    blurb: 'Reliability and Agent Ops keep models, servers and bots healthy.' },
  security: { id: 'security', name: 'Watchtower', job: 'Security (red & blue team)', accent: '#ff5a5a', departments: ['redteam', 'blueteam'], door: [0, 7.4], height: 17,
    blurb: 'Red Team attacks, Blue Team defends: security checks on everything RUDY ships.' },
  vault: { id: 'vault', name: 'Vault', job: 'Finance & budget', accent: '#ffd24a', departments: ['finance'], door: [0, 6.0], height: 11,
    blurb: 'Finance bots track spend and keep RUDY on its $0 budget.' },
  barracks: { id: 'barracks', name: 'Barracks', job: 'Rest after a finished mission', accent: '#a7c17a', departments: [], door: [-2.2, 5.75], height: 10,
    blurb: 'Bots with nothing to do rest here and gather round the campfire.' },
  mess: { id: 'mess', name: 'Mess Hall', job: 'Waiting on something', accent: '#ffb347', departments: [], door: [3.4, 3.6], height: 7,
    blurb: 'Bots waiting on an answer, an approval or another bot grab a coffee here.' },
};

export const BUILDING_IDS = Object.keys(BUILDINGS) as BuildingId[];

const ROAD_R = 32;          // ring road radius
const PLAZA_R = 13;         // plaza edge, where the spokes start
const LOT_R = 49;           // building centres
const RING_NODES = 36;
/** Ring buildings, by angle (0 = toward the camera, +z). The front 80° is the town gate. */
const RING: [BuildingId, number][] = [
  ['mess', 42], ['barracks', 76], ['vault', 110], ['power', 144], ['security', 180],
  ['intel', 216], ['studio', 250], ['workshop', 284], ['academy', 318],
];
export const SPOKES = [0, 90, 180, 270];
export const ROAD = { ring: ROAD_R, plaza: PLAZA_R, width: 6 };
const rad = (d: number) => (d * Math.PI) / 180;
const at = (deg: number, r: number): V2 => [Math.sin(rad(deg)) * r, Math.cos(rad(deg)) * r];

export type Lot = { id: BuildingId; pos: V2; rot: number; door: V2; angle: number };

/**
 * The Cloud Guardian (user 2026-12-15: "anime inspired 3D model for the big cloud model on the island").
 * Floats on its own cloud in the gap between the Studio and the Workshop, inside the home view, facing the gate.
 */
export const GUARDIAN = { pos: at(267, 64), yaw: Math.atan2(-at(267, 64)[0], 30 - at(267, 64)[1]), clear: 15 };

/** Where each building stands, which way it faces (rot about y), and its door in world space. */
export function lots(): Lot[] {
  const out: Lot[] = [{ id: 'hq', pos: [0, 0], rot: 0, door: [BUILDINGS.hq.door[0], BUILDINGS.hq.door[1]], angle: 0 }];
  for (const [id, deg] of RING) {
    const pos = at(deg, LOT_R);
    const rot = rad(deg) + Math.PI; // face the plaza (model front is +z)
    const [dx, dz] = BUILDINGS[id].door;
    const door: V2 = [pos[0] + dx * Math.cos(rot) + dz * Math.sin(rot), pos[1] - dx * Math.sin(rot) + dz * Math.cos(rot)];
    out.push({ id, pos, rot, door, angle: deg });
  }
  return out;
}

// ---------------------------------------------------------------- road graph
export type Graph = { nodes: V2[]; edges: number[][]; doorNode: Record<BuildingId, number> };

function link(g: { edges: number[][] }, a: number, b: number) {
  if (!g.edges[a].includes(b)) g.edges[a].push(b);
  if (!g.edges[b].includes(a)) g.edges[b].push(a);
}

export function buildGraph(lotList: Lot[] = lots()): Graph {
  const nodes: V2[] = [];
  const edges: number[][] = [];
  const add = (p: V2) => { nodes.push(p); edges.push([]); return nodes.length - 1; };
  const g = { nodes, edges };
  const ring = Array.from({ length: RING_NODES }, (_, i) => add(at((i * 360) / RING_NODES, ROAD_R)));
  ring.forEach((n, i) => link(g, n, ring[(i + 1) % RING_NODES]));
  const ringAt = (deg: number) => ring[Math.round((((deg % 360) + 360) % 360) / (360 / RING_NODES)) % RING_NODES];
  // Plaza loop around HQ and four spokes out to the ring.
  const plaza = SPOKES.map((d) => add(at(d, PLAZA_R)));
  plaza.forEach((n, i) => link(g, n, plaza[(i + 1) % plaza.length]));
  SPOKES.forEach((d, i) => {
    const mid = add(at(d, (PLAZA_R + ROAD_R) / 2));
    link(g, plaza[i], mid); link(g, mid, ringAt(d));
  });
  const doorNode = {} as Record<BuildingId, number>;
  for (const l of lotList) {
    const door = add(l.door);
    doorNode[l.id] = door;
    if (l.id === 'hq') { link(g, door, plaza[0]); continue; }
    const curb = add(at(l.angle, ROAD_R + ROAD.width / 2 + 0.5));
    link(g, door, curb); link(g, curb, ringAt(l.angle));
  }
  return { nodes, edges, doorNode };
}

const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Shortest walk between two nodes (A*). Returns node indices including both ends. */
export function route(g: Graph, from: number, to: number): number[] {
  if (from === to) return [from];
  const open = new Set([from]);
  const came = new Map<number, number>();
  const gs = new Map<number, number>([[from, 0]]);
  const fs = new Map<number, number>([[from, dist(g.nodes[from], g.nodes[to])]]);
  while (open.size) {
    let cur = -1; let best = Infinity;
    for (const n of open) { const f = fs.get(n) ?? Infinity; if (f < best) { best = f; cur = n; } }
    if (cur === to) {
      const path = [cur];
      while (came.has(cur)) { cur = came.get(cur)!; path.unshift(cur); }
      return path;
    }
    open.delete(cur);
    for (const nb of g.edges[cur]) {
      const t = (gs.get(cur) ?? Infinity) + dist(g.nodes[cur], g.nodes[nb]);
      if (t < (gs.get(nb) ?? Infinity)) {
        came.set(nb, cur); gs.set(nb, t); fs.set(nb, t + dist(g.nodes[nb], g.nodes[to])); open.add(nb);
      }
    }
  }
  return [from, to];
}

/** Waypoints between two buildings' doors, with a small sideways lane offset per bot so crowds don't stack. */
export function walkPath(g: Graph, from: BuildingId, to: BuildingId, lane = 0): V2[] {
  const ids = route(g, g.doorNode[from], g.doorNode[to]);
  const pts = ids.map((i) => g.nodes[i]);
  if (!lane) return pts;
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]; const b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0]; const dz = b[1] - a[1]; const L = Math.hypot(dx, dz) || 1;
    return i === 0 || i === pts.length - 1 ? p : [p[0] - (dz / L) * lane, p[1] + (dx / L) * lane] as V2;
  });
}

// ---------------------------------------------------------------- what each bot is doing
export function buildingFor(department: string): BuildingId {
  for (const id of BUILDING_IDS) if (BUILDINGS[id].departments.includes(department)) return id;
  return 'hq';
}

export function hashId(s: string) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }

/** One stop on a bot's rounds: go to `at`, then go inside (hidden) or stand outside doing `act` for `secs`. */
export type Stop = { at: BuildingId; inside: boolean; secs: number; act: 'work' | 'wait' | 'idle' | 'cheer' };
const ERRANDS: BuildingId[] = ['hq', 'intel', 'power', 'mess'];

/** The loop of stops a mission's bot repeats. Status decides where it goes; the id spreads bots across errands. */
export function itinerary(m: RudyMission): Stop[] {
  const home = buildingFor(departmentId(m));
  const h = hashId(m.id);
  switch (m.status) {
    case 'queued':
      return [{ at: 'hq', inside: false, secs: 9 + (h % 5), act: 'wait' }, { at: 'hq', inside: true, secs: 6, act: 'wait' }];
    case 'working': {
      const errand = ERRANDS.filter((b) => b !== home)[h % 3];
      return [
        // Mostly working in view outside the door (user: "so i can see them working"), with short trips inside.
        { at: home, inside: true, secs: 5 + (h % 4), act: 'work' },
        { at: home, inside: false, secs: 11 + (h % 6), act: 'work' },
        { at: errand, inside: errand !== 'mess', secs: errand === 'mess' ? 5 : 4, act: errand === 'mess' ? 'idle' : 'work' },
      ];
    }
    case 'reviewing':
      return [{ at: 'hq', inside: true, secs: 12, act: 'work' }, { at: 'hq', inside: false, secs: 5, act: 'wait' }];
    case 'waiting': case 'blocked':
      return [{ at: 'mess', inside: false, secs: 12 + (h % 6), act: 'wait' }, { at: 'mess', inside: true, secs: 8, act: 'idle' }];
    case 'done':
      // Off duty: rest inside, then a coffee at the Mess and a sit by the campfire. Honest downtime, not fake work.
      return [
        { at: 'barracks', inside: true, secs: 18 + (h % 25), act: 'idle' },
        { at: 'mess', inside: false, secs: 6 + (h % 4), act: 'idle' },
        { at: 'barracks', inside: false, secs: 8 + (h % 6), act: 'idle' },
      ];
    default:
      return [{ at: 'barracks', inside: true, secs: 60, act: 'idle' }];
  }
}

/** Which building a mission belongs to right now (for the building card and the minimap). */
export function stationOf(m: RudyMission): BuildingId { return itinerary(m)[0].at; }

const ACTIVE = new Set(['working', 'reviewing', 'queued', 'waiting', 'blocked']);
/** The bots the town draws: missions still in play first, then the most recent finished ones. */
export function onDuty(missions: RudyMission[], limit: number): RudyMission[] {
  return [...missions.filter((m) => ACTIVE.has(m.status)), ...missions.filter((m) => !ACTIVE.has(m.status))].slice(0, limit);
}

/** A bot as the town shows it: its latest job, and whether it is on shift. */
export type TownBot = RudyMission & { onShift?: boolean };
/**
 * RUDY's jobs finish in seconds and repeat about hourly, so a "working" status is almost never caught live
 * (user 2026-12-15: "i want to see bots working"). A bot whose last job finished within this window is on shift:
 * it works at its building between runs. Older ones are off duty.
 */
export const ON_SHIFT_MINUTES = 90;

/** One figure per bot (its latest job), on-shift bots shown working, busiest first. */
export function crew(missions: RudyMission[], nowMs: number, limit = 40): TownBot[] {
  const latest = new Map<string, RudyMission>();
  for (const m of missions) {
    const key = m.worker || m.id;
    const prev = latest.get(key);
    if (!prev || (m.updated ?? 0) > (prev.updated ?? 0)) latest.set(key, m);
  }
  const bots: TownBot[] = [...latest.values()].map((m) => {
    const recent = m.status === 'done' && typeof m.updated === 'number' && nowMs / 1000 - m.updated < ON_SHIFT_MINUTES * 60;
    return recent ? { ...m, status: 'working', onShift: true } : m;
  });
  const rank = (b: TownBot) => (b.status === 'working' ? 0 : ACTIVE.has(b.status) ? 1 : 2);
  return bots.sort((a, b) => rank(a) - rank(b) || (b.updated ?? 0) - (a.updated ?? 0)).slice(0, limit);
}

/** Spot to stand at outside a door: fanned out around it so several bots don't overlap. */
export function standSpot(lot: Lot, slot: number): V2 {
  const out: V2 = [lot.door[0] - lot.pos[0], lot.door[1] - lot.pos[1]];
  const L = Math.hypot(out[0], out[1]) || 1;
  const fx = out[0] / L; const fz = out[1] / L; // facing out of the door
  const col = (slot % 5) - 2; const row = Math.floor(slot / 5) % 3;
  const gap = 2.4; // bots are drawn 1.6x (BOT_GROW), so they need ~2.4 between them
  return [lot.door[0] + fx * (2.4 + row * gap) - fz * col * gap, lot.door[1] + fz * (2.4 + row * gap) + fx * col * gap];
}

/**
 * Move a walker up to `step` units along `path` from segment `seg`. Returns the new position and segment.
 * Bounded on purpose: an unbounded `while (step > 0)` can spin forever on a float leftover (step shrinks to a
 * denormal, step / d underflows to 0) and froze the whole app (user 2026-12-15 "it froze again").
 */
export function stepAlong(pos: V2, path: V2[], seg: number, step: number): { pos: V2; seg: number; heading: number | null } {
  let [x, z] = pos; let heading: number | null = null;
  for (let guard = 0; guard < 16 && step > 1e-6 && seg < path.length; guard++) {
    const [tx, tz] = path[seg];
    const dx = tx - x; const dz = tz - z; const d = Math.hypot(dx, dz);
    if (!(d >= 1e-3)) { seg++; continue; } // also skips NaN
    heading = Math.atan2(dx, dz);
    if (step >= d) { x = tx; z = tz; step -= d; seg++; }
    else { x += dx * (step / d); z += dz * (step / d); step = 0; }
  }
  if (!Number.isFinite(x) || !Number.isFinite(z)) { const end = path[path.length - 1] ?? [0, 0]; return { pos: [end[0], end[1]], seg: path.length, heading }; }
  return { pos: [x, z], seg, heading };
}
