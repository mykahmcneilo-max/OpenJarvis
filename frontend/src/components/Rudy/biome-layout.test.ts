import { describe, expect, it } from 'vitest';
import { biomeAt, BIOMES, biomeOf, cityBuildings, CITY_RADIUS, placeStations } from './biome-layout';
import type { Structure } from './world-layout';

const st = (id: string, kind: Structure['kind'] = 'camp'): Structure => ({ id, label: id, kind, pos: [0, 0], officer: 'General', active: 0 });
const ids = ['hq', 'intelligence', 'scouts', 'pathfinders', 'study', 'appdev', 'creative', 'media', 'reliability', 'agentops', 'redteam', 'blueteam', 'school', 'finance'];
const all = ids.map((id) => st(id, id === 'hq' ? 'command' : 'camp'));

describe('biomes', () => {
  it('maps divisions to the biome with the matching purpose', () => {
    expect(biomeOf('scouts')).toBe('forest');
    expect(biomeOf('appdev')).toBe('desert');
    expect(biomeOf('reliability')).toBe('snow');
    expect(biomeOf('school')).toBe('coast');
    expect(biomeOf('something-new')).toBe('coast');
    for (const b of Object.values(BIOMES)) expect(b.purpose.length).toBeGreaterThan(3);
  });
  it('puts the city in the middle and a biome in each quarter', () => {
    expect(biomeAt(2, 3)).toBeNull();
    expect(biomeAt(40, 0)).toBe('coast');
    expect(biomeAt(0, 40)).toBe('desert');
    expect(biomeAt(-40, 0)).toBe('forest');
    expect(biomeAt(0, -40)).toBe('snow');
  });
  it('places HQ at the centre and every station in the sector of its own biome, outside the city', () => {
    const pos = placeStations(all);
    expect(pos.get('hq')).toEqual([0, 0]);
    expect(pos.size).toBe(all.length);
    for (const s of all.filter((x) => x.id !== 'hq')) {
      const [x, z] = pos.get(s.id)!;
      expect(Math.hypot(x, z)).toBeGreaterThan(CITY_RADIUS + 8);
      expect(biomeAt(x, z)).toBe(biomeOf(s.id));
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
  it('builds a city around HQ that leaves the roads clear and is stable', () => {
    const stations = [...placeStations(all).values()];
    const b = cityBuildings(stations);
    expect(b.length).toBeGreaterThan(10);
    expect(cityBuildings(stations)).toEqual(b);
    for (const c of b) for (const p of stations) {
      if (!p[0] && !p[1]) continue;
      const along = (c.pos[0] * p[0] + c.pos[1] * p[1]) / Math.hypot(p[0], p[1]);
      const off = Math.abs(c.pos[0] * p[1] - c.pos[1] * p[0]) / Math.hypot(p[0], p[1]);
      expect(along > 0 && off < 1.5).toBe(false);
    }
  });
});
