import { describe, expect, it } from 'vitest';
import type { RudyMission } from '../../lib/rudy-feed';
import { bayCount, buildCutaway, FLOOR_H, liftPath, SHAFT_W } from './cutaway-layout';

const NOW = 1_800_000_000;
const mission = (id: string, status: string, department: string | null = 'school', extra: Partial<RudyMission> = {}): RudyMission => ({
  id, playbook: 'school.assignments_due', status, step: 1, total_steps: 4, department, worker: 'school-1', ...extra,
});

describe('Cutaway spire layout', () => {
  it('stacks departments on floors with no room overlapping the lift shaft or another room', () => {
    const { rooms, floors } = buildCutaway([mission('a', 'working', 'newdept')], NOW);
    expect(floors).toBe(6);
    expect(rooms.find((r) => r.id === 'hq')).toMatchObject({ floor: 0, y: -FLOOR_H });
    expect(rooms.find((r) => r.id === 'newdept')!.floor).toBe(5);
    for (const room of rooms) {
      expect(room.x0 >= SHAFT_W / 2 - 1e-9 || room.x1 <= -SHAFT_W / 2 + 1e-9).toBe(true);
      for (const other of rooms) {
        if (other === room || other.floor !== room.floor) continue;
        expect(room.x1 <= other.x0 + 1e-9 || other.x1 <= room.x0 + 1e-9).toBe(true);
      }
    }
  });

  it('widens busy rooms like merged rooms', () => {
    expect(bayCount('school', 0)).toBe(1);
    expect(bayCount('school', 3)).toBe(2);
    expect(bayCount('school', 9)).toBe(3);
    expect(bayCount('hq', 0)).toBe(2);
    const busy = Array.from({ length: 9 }, (_, i) => mission(`m${i}`, 'working'));
    expect(buildCutaway(busy, NOW).rooms.find((r) => r.id === 'school')!.bays).toBe(3);
  });

  it('puts queued agents in the surface lobby and working agents at desks in their own room', () => {
    const { rooms, units } = buildCutaway([mission('q', 'queued'), mission('w', 'working')], NOW);
    const school = rooms.find((r) => r.id === 'school')!;
    const q = units.find((u) => u.id === 'q')!;
    const w = units.find((u) => u.id === 'w')!;
    expect(q).toMatchObject({ room: 'lobby', pose: 'queue' });
    expect(q.pos[1]).toBe(0);
    expect(w).toMatchObject({ room: 'school', pose: 'work', facing: Math.PI });
    expect(w.pos[1]).toBe(school.y);
    expect(w.pos[0]).toBeGreaterThan(school.x0);
    expect(w.pos[0]).toBeLessThan(school.x1);
  });

  it('turns a room with a blocked mission into an incident room and sends its agent to the alarm', () => {
    const { rooms, units } = buildCutaway([mission('b', 'blocked', 'reliability')], NOW);
    expect(rooms.find((r) => r.id === 'reliability')!.blocked).toBe(1);
    expect(units[0]).toMatchObject({ pose: 'alarm', room: 'reliability' });
    expect(buildCutaway([mission('b', 'working', 'reliability')], NOW).rooms.find((r) => r.id === 'reliability')!.blocked).toBe(0);
  });

  it('shows open-mission progress and a result marker only for fresh results', () => {
    const fresh = buildCutaway([mission('d', 'done', 'school', { updated: NOW - 60 }), mission('w', 'working', 'school', { step: 2, total_steps: 4 })], NOW);
    const room = fresh.rooms.find((r) => r.id === 'school')!;
    expect(room.progress).toBe(0.5);
    expect(room.resultReady).toBe(true);
    const stale = buildCutaway([mission('d', 'done', 'school', { updated: NOW - 7200 })], NOW);
    expect(stale.rooms.find((r) => r.id === 'school')!).toMatchObject({ resultReady: false, progress: null });
  });

  it('routes a handoff between floors through the lift shaft', () => {
    expect(liftPath([3, -3.4, 0], [6, -3.4, 0])).toEqual([[6, -3.4, 0]]);
    expect(liftPath([3, -3.4, 0], [-5, -10.2, 0.5])).toEqual([[0, -3.4, 0.3], [0, -10.2, 0.3], [-5, -10.2, 0.5]]);
  });

  it('never draws cancelled missions', () => {
    expect(buildCutaway([mission('c', 'cancelled')], NOW).units).toEqual([]);
  });
});
