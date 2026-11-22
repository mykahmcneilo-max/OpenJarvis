import { describe, expect, it } from 'vitest';
import { BIOMES, BIOME_IDS, biomeAt, biomeOf, BRIDGES, bridgeOf, cityBuildings, deckLift, ISLANDS, ISLAND_SPACING, islandById, makeRoute, placeStations, pointAlong, routeTo } from './biome-layout';
import { bridgeParts } from './bridge-layout';
import { HEX_S, islandAt, terrainHeightAt, TILE_TOP, WATER_TOP } from './grounding';
import type { Structure } from './world-layout';

const st = (id: string, kind: Structure['kind'] = 'camp'): Structure => ({ id, label: id, kind, pos: [0, 0], officer: 'General', active: 0 });
const ids = ['hq', 'intelligence', 'scouts', 'pathfinders', 'study', 'appdev', 'creative', 'media', 'reliability', 'agentops', 'redteam', 'blueteam', 'school', 'finance'];
const all = ids.map((id) => st(id, id === 'hq' ? 'command' : 'camp'));
const sample = (a: [number, number], b: [number, number], n = 40) => Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n] as [number, number]);

describe('biomes', () => {
  it('maps divisions to the biome with the matching purpose', () => {
    expect(biomeOf('scouts')).toBe('forest');
    expect(biomeOf('appdev')).toBe('desert');
    expect(biomeOf('reliability')).toBe('snow');
    expect(biomeOf('school')).toBe('coast');
    expect(biomeOf('something-new')).toBe('coast');
    for (const b of Object.values(BIOMES)) expect(b.purpose.length).toBeGreaterThan(3);
  });
  it('has the city in the middle and one biome island in each direction', () => {
    expect(ISLANDS).toHaveLength(5);
    expect(islandById('city').center).toEqual([0, 0]);
    expect(biomeAt(2, 3)).toBeNull();
    expect(biomeAt(ISLAND_SPACING, 5)).toBe('coast');
    expect(biomeAt(0, ISLAND_SPACING)).toBe('desert');
    expect(biomeAt(-ISLAND_SPACING, 0)).toBe('forest');
    expect(biomeAt(0, -ISLAND_SPACING)).toBe('snow');
  });
  it('keeps every island separate, with clear sea between neighbours', () => {
    const edge = (r: number) => (r - 1) * Math.sqrt(3) * HEX_S + 2; // generous land radius
    const city = islandById('city');
    for (const id of BIOME_IDS) {
      const isl = islandById(id);
      expect(isl.hexR).toBeGreaterThanOrEqual(10);
      expect(Math.hypot(...isl.center) - edge(city.hexR) - edge(isl.hexR)).toBeGreaterThan(30); // open water between
      expect(islandAt(...isl.center)?.id).toBe(id);
    }
    for (let i = 1; i < ISLANDS.length; i++) for (let j = i + 1; j < ISLANDS.length; j++) {
      expect(Math.hypot(ISLANDS[i].center[0] - ISLANDS[j].center[0], ISLANDS[i].center[1] - ISLANDS[j].center[1])).toBeGreaterThan(100);
    }
  });
  it('places HQ at the centre and every station on the island of its own biome', () => {
    const pos = placeStations(all);
    expect(pos.get('hq')).toEqual([0, 0]);
    expect(pos.size).toBe(all.length);
    for (const s of all.filter((x) => x.id !== 'hq')) {
      const p = pos.get(s.id)!;
      expect(islandAt(...p)?.id).toBe(biomeOf(s.id));
      expect(terrainHeightAt(...p)).toBe(TILE_TOP);
      const c = islandById(biomeOf(s.id)).center;
      expect(Math.hypot(p[0] - c[0], p[1] - c[1])).toBeLessThan(30); // inside by a margin, not on the beach
    }
  });
  it('keeps stations apart and never produces NaN', () => {
    const pos = [...placeStations(all).values()];
    for (let i = 0; i < pos.length; i++) {
      expect(Number.isFinite(pos[i][0] + pos[i][1])).toBe(true);
      for (let j = i + 1; j < pos.length; j++) expect(Math.hypot(pos[i][0] - pos[j][0], pos[i][1] - pos[j][1])).toBeGreaterThan(7);
    }
    expect(placeStations([]).size).toBe(0);
  });
  it('builds a city that leaves the four bridge roads clear and is stable', () => {
    const b = cityBuildings();
    expect(b.length).toBeGreaterThan(20);
    expect(cityBuildings()).toEqual(b);
    for (const c of b) {
      expect(islandAt(...c.pos)?.id).toBe('city');
      for (const br of BRIDGES) {
        const len = Math.hypot(...br.a);
        const along = (c.pos[0] * br.a[0] + c.pos[1] * br.a[1]) / len;
        const off = Math.abs(c.pos[0] * br.a[1] - c.pos[1] * br.a[0]) / len;
        expect(along > 0 && off < 1.5).toBe(false);
      }
    }
  });
});

describe('bridges and routes', () => {
  it('has one long bridge per biome with both ends on land and open water between', () => {
    expect(BRIDGES).toHaveLength(4);
    for (const br of BRIDGES) {
      expect(br.length).toBeGreaterThan(40);
      expect(islandAt(...br.a)?.id).toBe('city');
      expect(islandAt(...br.b)?.id).toBe(br.biome);
      expect(sample(br.a, br.b).filter((p) => !islandAt(...p)).length).toBeGreaterThan(20); // most of the span is over water
      expect(bridgeOf(br.biome)).toBe(br);
    }
  });
  it('builds a deck with piers into the water and abutments sunk into the land at both ends', () => {
    for (const br of BRIDGES) {
      const parts = bridgeParts(br);
      expect(parts.length).toBeGreaterThan(30);
      const bottom = (p: (typeof parts)[number]) => p.pos[1] - p.size[1] / 2;
      expect(parts.filter((p) => bottom(p) <= WATER_TOP - 2).length).toBeGreaterThanOrEqual(4); // piers
      for (const end of [br.a, br.b]) {
        expect(parts.filter((p) => Math.hypot(p.pos[0] - end[0], p.pos[2] - end[1]) < 3 && bottom(p) < TILE_TOP).length).toBeGreaterThan(0);
      }
      for (const p of parts) expect(p.pos.every(Number.isFinite)).toBe(true);
    }
  });
  it('sends every station route over its bridge, never across water', () => {
    const pos = placeStations(all);
    for (const s of all.filter((x) => x.id !== 'hq')) {
      const target = pos.get(s.id)!;
      const pts = routeTo(target);
      const br = bridgeOf(biomeOf(s.id));
      expect(pts[0]).toEqual([0, 0]);
      expect(pts).toContainEqual(br.a);
      expect(pts).toContainEqual(br.b);
      expect(pts[pts.length - 1]).toEqual(target);
      for (let i = 1; i < pts.length; i++) {
        const onBridge = pts[i - 1] === br.a && pts[i] === br.b;
        if (!onBridge) for (const p of sample(pts[i - 1], pts[i])) expect(islandAt(...p)).not.toBeNull();
      }
      const route = makeRoute(pts);
      expect(route.bridgeFrom).toBeGreaterThan(20);
      expect(route.bridgeTo - route.bridgeFrom).toBeCloseTo(br.length);
    }
  });
  it('walks a route and lifts onto the deck only on the bridge', () => {
    const br = bridgeOf('snow');
    const route = makeRoute(routeTo([br.b[0] + 4, br.b[1] + 9]));
    const out = [0, 0, 0, 0];
    expect(pointAlong(route, 0, out).slice(0, 2)).toEqual([0, 0]);
    const mid = pointAlong(route, (route.bridgeFrom + route.bridgeTo) / 2, out);
    expect(islandAt(mid[0], mid[1])).toBeNull();
    expect(Math.hypot(mid[2], mid[3])).toBeCloseTo(1);
    expect(deckLift(route, 5)).toBe(0);
    expect(deckLift(route, (route.bridgeFrom + route.bridgeTo) / 2)).toBeGreaterThan(0.2);
    expect(deckLift(route, route.total)).toBe(0);
    expect(pointAlong(route, 1e9, out)[0]).toBeCloseTo(route.pts[route.pts.length - 1][0]);
  });
  it('keeps a city station route on the city island', () => {
    expect(routeTo([5, 5])).toEqual([[0, 0], [5, 5]]);
    expect(makeRoute(routeTo([5, 5])).bridgeFrom).toBe(-1);
  });
});
