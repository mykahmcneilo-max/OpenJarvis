import { describe, expect, it } from 'vitest';
import type { RudyMission } from '../../lib/rudy-feed';
import { buildWorld, officerFor, structureKind } from './world-layout';

const mission = (id: string, status: string, department: string | null = 'school'): RudyMission => ({
  id, playbook: 'school.assignments_due', status, step: 1, total_steps: 3, department, worker: 'school-1',
});
const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe('Field HQ world layout', () => {
  it('puts HQ in the middle and every department on the map once', () => {
    const { structures } = buildWorld([mission('a', 'working', 'newdept')]);
    expect(structures[0]).toMatchObject({ id: 'hq', kind: 'command', pos: [0, 0] });
    const ids = structures.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('newdept');
    expect(structureKind('school')).toBe('barracks');
    expect(structureKind('scouts')).toBe('camp');
  });

  it('stands a working unit at its own station and a queued one at HQ', () => {
    const { structures, units } = buildWorld([mission('w', 'working'), mission('q', 'queued')]);
    const school = structures.find((s) => s.id === 'school')!;
    const hq = structures.find((s) => s.id === 'hq')!;
    const w = units.find((u) => u.id === 'w')!;
    const q = units.find((u) => u.id === 'q')!;
    expect(w.station).toBe('school');
    expect(dist(w.pos, school.pos)).toBeLessThan(4.5);
    expect(q.station).toBe('hq');
    expect(dist(q.pos, hq.pos)).toBeLessThan(4.5);
  });

  it('moves a unit when its mission status changes', () => {
    const before = buildWorld([mission('m', 'working')]).units[0];
    const after = buildWorld([mission('m', 'done')]).units[0];
    expect(dist(before.pos, after.pos)).toBeGreaterThan(1);
    expect(after.station).toBe(before.station);
  });

  it('raises an incident only for blocked missions and clears it when fixed', () => {
    expect(buildWorld([mission('b', 'blocked')]).incidents).toEqual([
      expect.objectContaining({ missionId: 'b', station: 'school' }),
    ]);
    expect(buildWorld([mission('b', 'working')]).incidents).toEqual([]);
  });

  it('gives each structure a commanding officer from the council', () => {
    const { structures } = buildWorld([]);
    expect(structures.find((s) => s.id === 'hq')!.officer).toBe('Zack.1 · HQ');
    expect(officerFor('appdev')).toBe('Cody.2 · CTO');
    expect(officerFor('unknown')).toBe('General');
    expect(structures.every((s) => s.officer)).toBe(true);
  });

  it('counts only open missions as active', () => {
    const { structures } = buildWorld([mission('1', 'working'), mission('2', 'done'), mission('3', 'blocked')]);
    expect(structures.find((s) => s.id === 'school')!.active).toBe(2);
  });
});
