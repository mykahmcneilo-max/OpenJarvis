import type { RudyMission } from '../../lib/rudy-feed';
import { departmentId, departmentLabel, FLOOR_ASSIGNMENT_LIMIT, floorDepartments } from './floor-layout';

// Field HQ (D-031): every department is a structure on one shared map; agents walk between
// stations as their mission status changes. Pure data so the scene mapping can be tested.

export type StructureKind = 'command' | 'camp' | 'barracks' | 'workshop' | 'depot' | 'tower' | 'vault';
export type Vec2 = [number, number];
export type Structure = { id: string; label: string; kind: StructureKind; pos: Vec2; officer: string; active: number };
export type Unit = { id: string; mission: RudyMission; pos: Vec2; station: string; facing: number };
export type Incident = { id: string; missionId: string; station: string; pos: Vec2; label: string };

const kinds: Record<string, StructureKind> = {
  hq: 'command',
  intelligence: 'camp', scouts: 'camp', pathfinders: 'camp', study: 'camp',
  school: 'barracks',
  appdev: 'workshop', creative: 'workshop', media: 'workshop',
  reliability: 'depot', agentops: 'depot',
  redteam: 'tower', blueteam: 'tower',
  finance: 'vault',
};

// Commanding officers are the council heads (D-014).
const officers: Record<string, string> = {
  hq: 'Zack.1 · HQ',
  school: 'General', reliability: 'Cody.1 · CW5', agentops: 'Cody.1 · CW5',
  appdev: 'Cody.2 · CTO', creative: 'Cody.2 · CTO', media: 'Cody.2 · CTO',
  finance: 'CEO', study: 'CEO',
  intelligence: 'General', scouts: 'General', pathfinders: 'General',
  redteam: 'General', blueteam: 'General',
};

export const structureKind = (id: string): StructureKind => kinds[id] ?? 'camp';
export const officerFor = (id: string) => officers[id] ?? 'General';

export const statusColors: Record<string, string> = {
  queued: '#8aa0c8', working: '#ffb347', waiting: '#f5d76e', reviewing: '#38e1ff',
  blocked: '#ff4d5e', done: '#4be08a', cancelled: '#5b6680',
};
export const statusColor = (status: string) => statusColors[status] ?? statusColors.queued;

function hash(text: string) {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

/** HQ in the middle; the other departments on an inner and an outer ring. */
export function layoutStructures(missions: RudyMission[]): Structure[] {
  const ids = floorDepartments(missions);
  const others = ids.filter((id) => id !== 'hq');
  const inner = others.slice(0, 6);
  const outer = others.slice(6);
  const active = (id: string) => missions.filter((m) => departmentId(m) === id
    && m.status !== 'done' && m.status !== 'cancelled').length;
  const ring = (list: string[], radius: number, offset: number) => list.map((id, i) => {
    const a = offset + (i / list.length) * Math.PI * 2;
    return { id, label: departmentLabel(id), kind: structureKind(id),
      pos: [Math.cos(a) * radius, Math.sin(a) * radius] as Vec2, officer: officerFor(id), active: active(id) };
  });
  return [
    { id: 'hq', label: departmentLabel('hq'), kind: 'command', pos: [0, 0], officer: officerFor('hq'), active: active('hq') },
    ...ring(inner, 11.5, -Math.PI / 2),
    ...ring(outer, 21, -Math.PI / 2 + Math.PI / Math.max(outer.length, 1)),
  ];
}

// Where on a station each status stands, as an offset toward/away from HQ.
const statusSpot: Record<string, Vec2> = {
  working: [0, -2.4], reviewing: [2.2, -1.2], waiting: [-2.2, -1.2],
  blocked: [-1.6, 1.8], done: [1.8, 2.2], cancelled: [0, 3],
};

export function layoutUnits(missions: RudyMission[], structures: Structure[]): Unit[] {
  const at = new Map(structures.map((s) => [s.id, s]));
  const hq = at.get('hq')!;
  return missions.slice(0, FLOOR_ASSIGNMENT_LIMIT).map((mission) => {
    const queued = mission.status === 'queued';
    const station = queued ? hq : at.get(departmentId(mission)) ?? hq;
    const spot = queued ? [0, -3.2] as Vec2 : statusSpot[mission.status] ?? statusSpot.working;
    // Rotate the spot so "front" always faces HQ, then fan units out so they never stack.
    const toHq = Math.atan2(-station.pos[1], -station.pos[0]) || -Math.PI / 2;
    const r = toHq + Math.PI / 2;
    const h = hash(mission.id);
    const jx = ((h % 7) - 3) * 0.45;
    const jy = (((h >>> 3) % 5) - 2) * 0.45;
    const x = spot[0] + jx;
    const y = spot[1] + jy;
    const pos: Vec2 = [
      station.pos[0] + x * Math.cos(r) - y * Math.sin(r),
      station.pos[1] + x * Math.sin(r) + y * Math.cos(r),
    ];
    return { id: mission.id, mission, pos, station: station.id, facing: Math.atan2(station.pos[0] - pos[0], station.pos[1] - pos[1]) };
  });
}

/** A blocked mission raises an incident beacon at its station (nonviolent: a red drone and beacon). */
export function layoutIncidents(units: Unit[]): Incident[] {
  return units.filter((u) => u.mission.status === 'blocked').map((u) => ({
    id: `incident-${u.id}`, missionId: u.id, station: u.station,
    pos: [u.pos[0] - 0.9, u.pos[1] - 0.9], label: `${u.mission.playbook} is blocked`,
  }));
}

export function buildWorld(missions: RudyMission[]) {
  const structures = layoutStructures(missions);
  const units = layoutUnits(missions, structures);
  return { structures, units, incidents: layoutIncidents(units) };
}
