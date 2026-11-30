import { describe, expect, it } from 'vitest';
import { cityBuildings, ISLANDS, placeStations } from './biome-layout';
import { landmarks } from './culture-layout';
import { isLand, shoreT } from './island-shape';
import { buildTowns } from './town-layout';
import { buildWorld } from './world-layout';

const stations = () => { const w = buildWorld([]); const p = placeStations(w.structures); return w.structures.map((s) => p.get(s.id) ?? s.pos); };
const town = () => buildTowns(stations(), landmarks().map((l) => l.pos), cityBuildings().map((b) => b.pos));

describe('towns', () => {
  it('is deterministic and dense on every island', () => {
    expect(town().prims.length).toBe(town().prims.length);
    expect(town().houses).toEqual(town().houses);
    for (const isl of ISLANDS) {
      const n = town().houses.filter((h) => Math.hypot(h[0] - isl.center[0], h[1] - isl.center[1]) < isl.radius * 1.2).length;
      expect(n).toBeGreaterThan(isl.id === 'city' ? 5 : 24);
    }
  });
  it('keeps houses on flat dry ground, off stations, landmarks and each other', () => {
    const t = town(); const st = stations(); const lm = landmarks();
    for (const h of t.houses) {
      expect(isLand(h[0], h[1])).toBe(true);
      const isl = ISLANDS.reduce((b, i) => (Math.hypot(i.center[0] - h[0], i.center[1] - h[1]) < Math.hypot(b.center[0] - h[0], b.center[1] - h[1]) ? i : b));
      expect(shoreT(isl.spec, h[0], h[1])).toBeLessThanOrEqual(0.8);
      for (const s of st) expect(Math.hypot(s[0] - h[0], s[1] - h[1])).toBeGreaterThan(8);
      for (const l of lm) expect(Math.hypot(l.pos[0] - h[0], l.pos[1] - h[1])).toBeGreaterThan(9);
    }
    for (let i = 0; i < t.houses.length; i++) for (let j = i + 1; j < t.houses.length; j++) {
      expect(Math.hypot(t.houses[i][0] - t.houses[j][0], t.houses[i][1] - t.houses[j][1])).toBeGreaterThan(3.9);
    }
  });
  it('gives every island a closed ring street to walk', () => {
    const t = town();
    for (const isl of ISLANDS) expect(t.streets.some((s) => s.island === isl.id && s.closed)).toBe(true);
  });
});
