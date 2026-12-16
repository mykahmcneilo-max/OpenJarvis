import { describe, expect, it } from 'vitest';
import type { RudyMission } from '../../lib/rudy-feed';
import { BUILDING_IDS, BUILDINGS, ROAD, buildGraph, buildingFor, itinerary, lots, onDuty, route, stepAlong, walkPath } from './town-plan';

const mission = (status: string, department = 'appdev', id = 'm1'): RudyMission =>
  ({ id, playbook: 'Build it', status, step: 1, total_steps: 3, department });

describe('RUDY Town plan', () => {
  it('gives every building one lot, HQ in the middle, the rest outside the ring road', () => {
    const l = lots();
    expect(l.map((x) => x.id).sort()).toEqual([...BUILDING_IDS].sort());
    expect(l.find((x) => x.id === 'hq')!.pos).toEqual([0, 0]);
    for (const x of l.filter((x) => x.id !== 'hq')) expect(Math.hypot(...x.pos)).toBeGreaterThan(ROAD.ring + ROAD.width);
  });

  it('turns every ring building to face the plaza, so its door is nearer the middle than the building', () => {
    for (const x of lots().filter((x) => x.id !== 'hq')) expect(Math.hypot(...x.door)).toBeLessThan(Math.hypot(...x.pos));
  });

  it('keeps buildings from overlapping', () => {
    const l = lots();
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      expect(Math.hypot(l[i].pos[0] - l[j].pos[0], l[i].pos[1] - l[j].pos[1])).toBeGreaterThan(22);
    }
  });

  it('connects every door to every other door by road', () => {
    const g = buildGraph();
    for (const a of BUILDING_IDS) for (const b of BUILDING_IDS) {
      const r = route(g, g.doorNode[a], g.doorNode[b]);
      expect(r[0]).toBe(g.doorNode[a]);
      expect(r[r.length - 1]).toBe(g.doorNode[b]);
      for (let i = 1; i < r.length; i++) expect(g.edges[r[i - 1]]).toContain(r[i]);
    }
  });

  it('walks the roads instead of cutting across lots', () => {
    const p = walkPath(buildGraph(), 'workshop', 'vault');
    expect(p.length).toBeGreaterThan(4);
    // every middle point is on the ring road or a driveway, never inside another building's lot
    const others = lots().filter((l) => l.id !== 'workshop' && l.id !== 'vault');
    for (const pt of p.slice(1, -1)) for (const l of others) expect(Math.hypot(pt[0] - l.pos[0], pt[1] - l.pos[1])).toBeGreaterThan(7);
  });

  it('sends each department to its own building', () => {
    expect(buildingFor('appdev')).toBe('workshop');
    expect(buildingFor('scouts')).toBe('intel');
    expect(buildingFor('finance')).toBe('vault');
    expect(buildingFor('redteam')).toBe('security');
    expect(buildingFor('something-new')).toBe('hq');
    for (const id of BUILDING_IDS) expect(BUILDINGS[id].name.length).toBeGreaterThan(2);
  });

  it('gives each status its rounds', () => {
    expect(itinerary(mission('working'))[0]).toMatchObject({ at: 'workshop', inside: true, act: 'work' });
    expect(itinerary(mission('working')).length).toBe(3);
    expect(itinerary(mission('working'))[2].at).not.toBe('workshop');
    expect(itinerary(mission('queued'))[0].at).toBe('hq');
    expect(itinerary(mission('reviewing'))[0].at).toBe('hq');
    expect(itinerary(mission('waiting'))[0].at).toBe('mess');
    expect(itinerary(mission('blocked'))[0].at).toBe('mess');
    expect(itinerary(mission('done'))[0].at).toBe('barracks');
    expect(itinerary(mission('done')).every((s) => s.act !== 'work')).toBe(true);
  });

  it('puts missions still in play on the map before finished ones', () => {
    const list = [mission('done', 'appdev', 'a'), mission('done', 'appdev', 'b'), mission('working', 'appdev', 'c')];
    expect(onDuty(list, 2).map((m) => m.id)).toEqual(['c', 'a']);
  });

  it('stepAlong always finishes and still arrives (froze the app when it could spin forever)', () => {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let t = 0; t < 20000; t++) {
      const target: [number, number] = [(rnd() - 0.5) * 100, (rnd() - 0.5) * 100];
      const step = rnd() * 0.5;
      const r = stepAlong([target[0] - step * 0.999999, target[1]], [target, [0, 0]], 0, step);
      expect(Number.isFinite(r.pos[0]) && Number.isFinite(r.pos[1])).toBe(true);
    }
    let pos: [number, number] = [0, 0]; let seg = 0; let frames = 0;
    const path: [number, number][] = [[10, 0], [10, 10], [-5, 10], [-5, -20]];
    while (seg < path.length && frames < 2000) { const r = stepAlong(pos, path, seg, 8.5 / 60); pos = r.pos; seg = r.seg; frames++; }
    expect(seg).toBe(path.length);
    expect(frames).toBeLessThan(470);
    expect(stepAlong([NaN, 0], path, 0, 1).pos).toEqual([-5, -20]);
  });
});
