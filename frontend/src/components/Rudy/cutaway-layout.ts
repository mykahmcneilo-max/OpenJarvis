import type { RudyMission } from '../../lib/rudy-feed';
import { departmentId, departmentLabel, FLOOR_ASSIGNMENT_LIMIT, floorDepartments } from './floor-layout';
import { officerFor, structureKind, type StructureKind } from './world-layout';

// Cutaway (D-033): the RUDY command spire in cross-section. One room per department, floors linked
// by a lift shaft at x = 0, agents placed by mission status. Mechanics studied from cutaway management
// games (Inspiration Board 02); the look is RUDY's own. Pure data so the mapping can be tested.

export type Vec3 = [number, number, number];
export type Pose = 'work' | 'idle' | 'review' | 'alarm' | 'rest' | 'queue';
export type Room = {
  id: string; label: string; kind: StructureKind; officer: string;
  floor: number; x0: number; x1: number; y: number; bays: number; side: -1 | 1;
  open: number; done: number; blocked: number; progress: number | null; resultReady: boolean;
};
export type CutawayUnit = { id: string; mission: RudyMission; room: string; pos: Vec3; facing: number; pose: Pose };

export const BAY_W = 4.2;
export const FLOOR_H = 3.4;
export const SHAFT_W = 2.6;
export const ROOM_DEPTH = 3;
export const RESULT_FRESH_SECONDS = 3600;

const plan: string[][] = [
  ['hq', 'agentops'],
  ['intelligence', 'scouts', 'pathfinders', 'study'],
  ['school', 'finance'],
  ['appdev', 'creative', 'media'],
  ['reliability', 'redteam', 'blueteam'],
];

const isOpen = (m: RudyMission) => m.status !== 'done' && m.status !== 'cancelled';

/** Busy departments get wider rooms (1 to 3 bays), like merged rooms; HQ is always at least 2. */
export function bayCount(id: string, open: number) {
  const bays = open >= 8 ? 3 : open >= 3 ? 2 : 1;
  return id === 'hq' ? Math.max(2, bays) : bays;
}

export function floorPlan(missions: RudyMission[]): string[][] {
  const known = new Set(plan.flat());
  const extra = floorDepartments(missions).filter((id) => !known.has(id));
  const floors = plan.map((floor) => [...floor]);
  for (let i = 0; i < extra.length; i += 4) floors.push(extra.slice(i, i + 4));
  return floors;
}

/** Rooms alternate right and left of the lift shaft, filling outward. */
export function layoutRooms(missions: RudyMission[], now: number): Room[] {
  const rooms: Room[] = [];
  floorPlan(missions).forEach((ids, floor) => {
    const y = -(floor + 1) * FLOOR_H;
    let left = -SHAFT_W / 2;
    let right = SHAFT_W / 2;
    ids.forEach((id, i) => {
      const here = missions.filter((m) => departmentId(m) === id);
      const open = here.filter(isOpen);
      const bays = bayCount(id, open.length);
      const width = bays * BAY_W;
      const side: -1 | 1 = i % 2 === 0 ? 1 : -1;
      const x0 = side === 1 ? right : left - width;
      const x1 = side === 1 ? right + width : left;
      if (side === 1) right = x1;
      else left = x0;
      const stepped = open.filter((m) => m.total_steps > 0 && m.status !== 'queued');
      const total = stepped.reduce((sum, m) => sum + m.total_steps, 0);
      const done = stepped.reduce((sum, m) => sum + Math.max(0, Math.min(m.step, m.total_steps)), 0);
      rooms.push({
        id, label: departmentLabel(id), kind: structureKind(id), officer: officerFor(id),
        floor, x0, x1, y, bays, side,
        open: open.length,
        done: here.filter((m) => m.status === 'done').length,
        blocked: here.filter((m) => m.status === 'blocked').length,
        progress: total ? done / total : null,
        resultReady: here.some((m) => m.status === 'done' && typeof m.updated === 'number' && now - m.updated < RESULT_FRESH_SECONDS),
      });
    });
  });
  return rooms;
}

const clamp = (x: number, room: Room) => Math.max(room.x0 + 0.45, Math.min(room.x1 - 0.45, x));
const toward = (dx: number, dz: number) => Math.atan2(dx, dz);

/** Where each agent stands: desks for work, the door for review, the alarm for blocked, the lobby for queued. */
export function layoutCutawayUnits(missions: RudyMission[], rooms: Room[]): CutawayUnit[] {
  const byId = new Map(rooms.map((room) => [room.id, room]));
  const hq = byId.get('hq') ?? rooms[0];
  const count = new Map<string, number>();
  const next = (key: string) => {
    const n = count.get(key) ?? 0;
    count.set(key, n + 1);
    return n;
  };
  return missions.filter((m) => m.status !== 'cancelled').slice(0, FLOOR_ASSIGNMENT_LIMIT).map((mission) => {
    if (mission.status === 'queued' || !hq) {
      const k = next('lobby');
      return { id: mission.id, mission, room: 'lobby', pos: [SHAFT_W / 2 + 1.6 + k * 0.9, 0, 0.6], facing: toward(-1, 0), pose: 'queue' as Pose };
    }
    const room = byId.get(departmentId(mission)) ?? hq;
    const width = room.x1 - room.x0;
    const door = room.side === 1 ? room.x0 : room.x1;
    const inward = room.side;
    const k = next(`${room.id}:${mission.status}`);
    let x: number;
    let z: number;
    let facing: number;
    let pose: Pose;
    switch (mission.status) {
      case 'reviewing':
        x = door + inward * (0.9 + (k % 3) * 0.7);
        z = 0.7 - Math.floor(k / 3) * 0.4;
        facing = toward(-inward, 0);
        pose = 'review';
        break;
      case 'waiting':
        x = room.x0 + width * 0.5 + ((k % 5) - 2) * 0.8;
        z = 1.0 - Math.floor(k / 5) * 0.35;
        facing = 0;
        pose = 'idle';
        break;
      case 'blocked': {
        const a = k * 2.4;
        x = room.x0 + width / 2 + Math.cos(a) * 1.2;
        z = Math.sin(a) * 0.8;
        facing = toward(room.x0 + width / 2 - x, -z);
        pose = 'alarm';
        break;
      }
      case 'done':
        x = room.side === 1 ? room.x1 - 0.8 - (k % 4) * 0.65 : room.x0 + 0.8 + (k % 4) * 0.65;
        z = 1.05 - Math.floor(k / 4) * 0.4;
        facing = 0;
        pose = 'rest';
        break;
      default: {
        const desks = room.bays * 2;
        x = room.x0 + ((k % desks) + 0.5) * (width / desks);
        z = -0.55 + Math.floor(k / desks) * 0.55;
        facing = Math.PI;
        pose = 'work';
      }
    }
    return { id: mission.id, mission, room: room.id, pos: [clamp(x, room), room.y, z], facing, pose };
  });
}

/** Route between two spots: straight along a floor, otherwise walk to the shaft, ride, walk out. */
export function liftPath(from: Vec3, to: Vec3, shaftX = 0): Vec3[] {
  if (Math.abs(from[1] - to[1]) < 0.01) return [to];
  return [[shaftX, from[1], 0.3], [shaftX, to[1], 0.3], to];
}

export function buildCutaway(missions: RudyMission[], now: number) {
  const rooms = layoutRooms(missions, now);
  const floors = rooms.reduce((n, room) => Math.max(n, room.floor + 1), 0);
  return { rooms, units: layoutCutawayUnits(missions, rooms), floors };
}
