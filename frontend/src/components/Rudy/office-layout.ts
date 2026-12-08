import type { RudyMission } from '../../lib/rudy-feed';
import { buildingFor, departmentId, departmentLabel, floorDepartments, zoneRank } from './floor-layout';

/** RUDY Office floor plan (Pixel Agents / BagIdea Office concept): one open-front room per team with a desk for every
 *  bot, an Approvals room where bots that need a yes queue up, and a Lounge where idle bots hang out. Two rows of rooms
 *  face each other across one corridor, so a bot can walk anywhere: out of its room, along the corridor, into another.
 *  World units are metres. x runs left-right, z runs from the back wall (-) toward the camera (+). */

export type Vec2 = [number, number];
export type RoomKind = 'team' | 'approvals' | 'lounge';
export type Room = {
  id: string; label: string; kind: RoomKind; row: 'back' | 'front';
  x0: number; z0: number; w: number; d: number; // min corner and size
  /** Spots on the open floor (approvals queue, lounge seats). Team rooms use desks instead. */
  spots: Vec2[];
};
export type Desk = { missionId: string; roomId: string; seat: Vec2; desk: Vec2 };
export type Goal = 'desk' | 'approvals' | 'lounge'; export type Face = 'neutral' | 'focused' | 'thinking' | 'sweat' | 'question' | 'happy' | 'flat' | 'sleep';
export type BotPlan = { missionId: string; desk: Desk; goal: Goal; spot: Vec2; roomId: string };
export type WalkTarget = 'command' | 'desk' | 'qa' | 'checkpoint' | 'bin' | 'cot';
export type OfficePlan = { rooms: Room[]; bots: BotPlan[]; width: number; depth: number; corridor: [number, number] };
export type RoadGraph = { nodes: { id: string; at: Vec2 }[]; edges: [string, string][] };
export type ModelSeat = { id: string; name: string; kind: string; on: boolean; resetAt?: number };

export const DESK_PX = 2.6; // desk pitch across a row
export const DESK_PZ = 2.9; // desk pitch front to back
const PAD = 1.1;
const AISLE = 1.4;
export const CORRIDOR = 3.4;
const GAP = 0.3; // wall thickness between neighbouring rooms
const SEAT_BEHIND = 0.8; // the chair sits this far behind the desk centre (away from the camera)
/** Bots sit facing the camera across their desk, like Pixel Agents: you see their faces. three.js yaw for +z. */
export const FACING = 0;

/** U1 quest tracker: active missions as quests, busiest first (working, then review/retry, then waiting, then queued), at most 4. */ export function questsFor(missions: RudyMission[]) {
  const rank: Record<string, number> = { working: 0, reviewing: 1, retry: 1, blocked: 2, waiting: 2, queued: 3 };
  return missions.filter((m) => m.status in rank).sort((a, b) => rank[a.status] - rank[b.status]).slice(0, 4).map((m) => ({
    id: m.id,
    title: m.playbook.replace(/[_.-]+/g, ' '),
    building: buildingFor(departmentId(m)).building,
    worker: m.worker ?? 'unassigned',
    step: Math.min(m.step + 1, Math.max(m.total_steps, 1)),
    total: Math.max(m.total_steps, 1),
    status: m.status
  }));
}
/** U3 rough time left, 4 min a step. */ export const etaText = (step: number, total: number) => (step >= total ? 'almost done' : `about ${(total - step) * 4} min left`); /** U3 bar colour by status. */ export const questColor = (s: string) => (s === 'working' ? '#a6ff7a' : s === 'reviewing' || s === 'retry' ? '#7ab8ff' : s === 'queued' ? '#c9b880' : '#ffb347'); /** A1 emote over a bot's head by mission status (nothing while working). */
export const emoteFor = (status: string): string => (status === 'waiting' || status === 'blocked' ? '?' : status === 'reviewing' ? '…' : status === 'retry' ? '!' : status === 'done' ? '✓' : status === 'queued' ? 'Zz' : ''); export const faceGlyph = (face: Face): string => ({ 'neutral': '-_-', 'focused': '>_<', 'thinking': 'o_O', 'sweat': '^_^;', 'question': '?_?', 'happy': '^_^', 'flat': '-.-', 'sleep': 'z_z' }[face]);
export const faceFor = (status: string): Face => (status === 'working' ? 'focused' : status === 'reviewing' ? 'thinking' : status === 'retry' ? 'sweat' : status === 'blocked' || status === 'waiting' ? 'question' : status === 'done' ? 'happy' : status === 'cancelled' ? 'flat' : status === 'asleep' ? 'sleep' : 'neutral');
/** Where a mission's bot should be, from its status (BagIdea spatial states). */
export function goalFor(status: string): Goal {
  if (status === 'waiting' || status === 'blocked' || status === 'reviewing') return 'approvals';
  if (status === 'queued') return 'lounge';
  return 'desk'; // working types at its desk; done and cancelled sit back at it
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

function teamGrid(n: number) {
  const cols = Math.max(2, Math.min(5, Math.ceil(Math.sqrt(n * 1.4))));
  return { cols, rows: Math.max(1, Math.ceil(n / cols)) };
}

/** Diorama lighting per time of day (W5): sunny table by day, warm dusk, cool moonlit night. */
export function dioramaSky(phase: 'day' | 'dusk' | 'night') {
  return phase === 'night' ? { sky: '#22304d', sun: 0.6, sunColor: '#a9c2ff', hemi: 0.3 }
    : phase === 'dusk' ? { sky: '#f3cfa8', sun: 1.4, sunColor: '#ffc184', hemi: 0.45 }
      : { sky: '#bfe0f2', sun: 2.1, sunColor: '#fff0d6', hemi: 0.6 };
}

/** Lay out the office for the missions on show. Deterministic: same missions, same office. */
export function planOffice(missions: RudyMission[]): OfficePlan {
  const order = floorDepartments(missions);
  const byTeam = new Map<string, RudyMission[]>();
  for (const m of missions) byTeam.set(departmentId(m), [...(byTeam.get(departmentId(m)) ?? []), m]);
  const teams = [...order];
  if (!teams.length) teams.push('hq');

  type Draft = Omit<Room, 'x0' | 'z0' | 'row' | 'spots'> & { n: number };
  const drafts: Draft[] = teams.map((id) => {
    const n = byTeam.get(id)?.length ?? 0;
    const { cols, rows } = teamGrid(n);
    return { id, label: departmentLabel(id), kind: 'team', n, w: cols * DESK_PX + PAD * 2, d: rows * DESK_PZ + PAD + AISLE };
  });
  const queued = missions.filter((m) => goalFor(m.status) === 'approvals');
  const qCols = 4;
  const qRows = Math.max(2, Math.ceil(queued.length / qCols));
  const approvals: Draft = { id: 'approvals', label: 'Approvals', kind: 'approvals', n: queued.length, w: 7.2, d: Math.max(6.2, qRows * 1.3 + 3.6) };
  const lounge: Draft = { id: 'lounge', label: 'Lounge', kind: 'lounge', n: 0, w: 8.4, d: 6.6 };

  // Team rooms fill whichever row is shorter, biggest first; Approvals joins the back row, the Lounge the front.
  const back: Draft[] = []; const front: Draft[] = [];
  const width = (row: Draft[]) => row.reduce((s, r) => s + r.w + GAP, 0);
  for (const r of [...drafts].sort((a, b) => b.w - a.w || a.id.localeCompare(b.id))) (width(back) <= width(front) ? back : front).push(r);
  back.push(approvals); front.unshift(lounge);
  const keep = (row: Draft[]) => row.sort((a, b) => zoneRank(a.id) - zoneRank(b.id) || order.indexOf(a.id) - order.indexOf(b.id)); // stable left-to-right by team order
  keep(back); keep(front);
  back.sort((a, b) => (a.kind === 'approvals' ? 1 : 0) - (b.kind === 'approvals' ? 1 : 0)); // Approvals at the right end
  front.sort((a, b) => (a.kind === 'lounge' ? -1 : 0) - (b.kind === 'lounge' ? -1 : 0)); // Lounge at the left end

  // Rooms in a row share one depth, so each row is a clean band and the office a tidy rectangle.
  for (const row of [back, front]) { const deep = Math.max(...row.map((r) => r.d)); for (const r of row) r.d = deep; }
  const rooms: Room[] = [];
  const place = (row: Draft[], which: 'back' | 'front') => {
    const total = width(row) - GAP;
    let x = -total / 2;
    for (const r of row) {
      const z0 = which === 'back' ? -CORRIDOR / 2 - r.d : CORRIDOR / 2;
      const { n: _n, ...rest } = r;
      void _n;
      rooms.push({ ...rest, row: which, x0: x, z0, spots: [] });
      x += r.w + GAP;
    }
  };
  place(back, 'back'); place(front, 'front');
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  // Floor spots: an orderly queue in Approvals (facing the scanner at the back), loose seats around the Lounge.
  const ap = roomById.get('approvals')!;
  for (let i = 0; i < qCols * qRows; i++) {
    const c = i % qCols; const r = Math.floor(i / qCols);
    ap.spots.push([ap.x0 + 1.5 + c * 1.4, ap.z0 + 3.4 + r * 1.3]);
  }
  const lo = roomById.get('lounge')!;
  for (let i = 0; i < 10; i++) {
    const h = hash(`lounge${i}`);
    lo.spots.push([lo.x0 + 1.2 + ((h & 0xff) / 255) * (lo.w - 2.4), lo.z0 + AISLE + 0.6 + (((h >>> 8) & 0xff) / 255) * (lo.d - AISLE - 1.6)]);
  }

  // Desks: rows from the back of the room, each chair behind its desk so the bot faces the camera; an aisle where the
  // room opens to the corridor.
  const desks = new Map<string, Desk>();
  for (const id of teams) {
    const room = roomById.get(id)!;
    const list = [...(byTeam.get(id) ?? [])].sort((a, b) => a.id.localeCompare(b.id)); // a bot keeps its desk
    const { cols } = teamGrid(list.length);
    const firstZ = room.row === 'back' ? room.z0 + PAD + 0.9 : room.z0 + AISLE + 1.2;
    list.forEach((m, i) => {
      const c = i % cols; const r = Math.floor(i / cols);
      const x = room.x0 + PAD + (c + 0.5) * DESK_PX;
      const dz = firstZ + r * DESK_PZ;
      desks.set(m.id, { missionId: m.id, roomId: id, desk: [x, dz], seat: [x, dz - SEAT_BEHIND] });
    });
  }

  const approvalIndex = new Map(queued.map((m, i) => [m.id, i]));
  const bots: BotPlan[] = missions.map((m) => {
    const desk = desks.get(m.id)!;
    const goal = goalFor(m.status);
    if (goal === 'approvals') return { missionId: m.id, desk, goal, roomId: 'approvals', spot: ap.spots[approvalIndex.get(m.id)! % ap.spots.length] };
    if (goal === 'lounge') return { missionId: m.id, desk, goal, roomId: 'lounge', spot: lo.spots[hash(m.id) % lo.spots.length] };
    return { missionId: m.id, desk, goal, roomId: desk.roomId, spot: desk.seat };
  });

  const xs = rooms.flatMap((r) => [r.x0, r.x0 + r.w]);
  const zs = rooms.flatMap((r) => [r.z0, r.z0 + r.d]);
  return { rooms, bots, width: Math.max(...xs) - Math.min(...xs), depth: Math.max(...zs) - Math.min(...zs), corridor: [Math.min(...xs), Math.max(...xs)] };
}

/** Path from one spot to another that stays out of walls and desks: walk down the gap beside the desk to the corridor,
 *  along the corridor, then up the target room's gap. Spots in the same open room connect directly. */
export function walkPoints(g: RoadGraph, from: string, to: string): Vec2[] { const path = roadPath(g, from, to); return path.map((id) => g.nodes.find((n) => n.id === id)!.at) as Vec2[]; } export function roadPath(g: RoadGraph, from: string, to: string): string[] { const ids = new Set(g.nodes.map((n) => n.id)); if (!ids.has(from) || !ids.has(to)) return []; const prev = new Map<string, string>([[from, '']]); const todo = [from]; while (todo.length) { const at = todo.shift()!; if (at === to) break; for (const [a, b] of g.edges) { const next = a === at ? b : b === at ? a : ''; if (next && !prev.has(next)) { prev.set(next, at); todo.push(next); } } } if (!prev.has(to)) return []; const path = [to]; while (path[0] !== from) path.unshift(prev.get(path[0])!); return path; } export function route(plan: OfficePlan, from: { roomId: string; at: Vec2 }, to: { roomId: string; at: Vec2 }): Vec2[] {
  const room = (id: string) => plan.rooms.find((r) => r.id === id);
  const lane = (roomId: string, p: Vec2): number => (room(roomId)?.kind === 'team' ? p[0] + DESK_PX / 2 : p[0]);
  if (from.roomId === to.roomId && room(from.roomId)?.kind !== 'team') return [to.at];
  const a = lane(from.roomId, from.at); const b = lane(to.roomId, to.at);
  const path: Vec2[] = [];
  if (a !== from.at[0]) path.push([a, from.at[1]]);
  path.push([a, 0], [b, 0]);
  if (b !== to.at[0]) path.push([b, to.at[1]]);
  path.push(to.at);
  return path;
}

/** Which room a point is in (or 'corridor'). */
export function roomAt(plan: OfficePlan, p: Vec2): string {
  const r = plan.rooms.find((q) => p[0] >= q.x0 && p[0] <= q.x0 + q.w && p[1] >= q.z0 && p[1] <= q.z0 + q.d);
  return r?.id ?? 'corridor';
}

/** Short name for a bot's name tag: "rel-2 (regression)" -> "rel-2". */
export function modelCards(seats: ModelSeat[], now: number): { id: string; name: string; state: 'awake' | 'asleep' | 'off'; clock: string }[] { return seats.map((s) => { const left = s.resetAt ? Math.ceil((s.resetAt - now) / 60000) : 0; const state = !s.on ? 'off' : left > 0 ? 'asleep' : 'awake'; const clock = state !== 'asleep' ? '' : left >= 60 ? Math.floor(left / 60) + 'h ' + (left % 60) + 'm' : left + 'm'; return { id: s.id, name: s.name, state, clock }; }); }
export function roadGraph(plan: OfficePlan): RoadGraph { const back = plan.rooms.find((r) => r.row === 'back'); const cz = back ? back.z0 + back.d + CORRIDOR / 2 : 0; const [w, e] = plan.corridor; const nodes: RoadGraph['nodes'] = [{ id: 'corridor-west', at: [w, cz] }, { id: 'corridor-east', at: [e, cz] }]; const edges: RoadGraph['edges'] = [['corridor-west', 'corridor-east']]; for (const r of plan.rooms) { const x = r.x0 + r.w / 2; nodes.push({ id: r.id, at: [x, r.row === 'back' ? r.z0 + r.d : r.z0] }); edges.push([r.id, x - w <= e - x ? 'corridor-west' : 'corridor-east']); } return { nodes, edges }; }
export function toneColor(tone: 'ready' | 'soon' | 'late'): string { return tone === 'ready' ? '#4ade80' : tone === 'soon' ? '#facc15' : '#94a3b8'; } export function sleepClock(resetAt: number, now: number): { text: string; tone: 'ready' | 'soon' | 'late' } { const left = Math.ceil(resetAt - now); if (left <= 0) return { text: 'awake', tone: 'ready' }; const pad = (n: number) => String(n).padStart(2, '0'); const text = left < 3600 ? Math.floor(left / 60) + ':' + pad(left % 60) : Math.floor(left / 3600) + ':' + pad(Math.floor((left % 3600) / 60)); return { text, tone: left < 600 ? 'soon' : 'late' }; } export function nearestNode(g: RoadGraph, at: Vec2): string { let best = ''; let bestD = Infinity; for (const n of g.nodes) { const d = Math.hypot(n.at[0] - at[0], n.at[1] - at[1]); if (d < bestD) { bestD = d; best = n.id; } } return best; }

export function tagName(m: Pick<RudyMission, 'worker' | 'playbook'>): string {
  const w = (m.worker ?? '').replace(/\s*\(.*\)\s*$/, '').trim();
  return w || m.playbook.split('.').pop() || 'bot';
}
