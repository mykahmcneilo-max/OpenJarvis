import { describe, expect, it } from 'vitest';
import type { RudyMission } from '../../lib/rudy-feed';
import { islandById } from './biome-layout';
import { layoutHarbor, MAX_SHIPS, SEA_RADIUS } from './harbor-layout';

const now = 1_000_000;
const m = (id: string, status: string, ageS: number): RudyMission =>
  ({ id, playbook: 'p', status, step: 1, total_steps: 3, updated: now - ageS });

describe('layoutHarbor', () => {
  it('puts only active missions idle for 10+ minutes to sea, longest first', () => {
    const ships = layoutHarbor([m('fresh', 'working', 60), m('old', 'working', 3600), m('older', 'waiting', 7200),
      m('done', 'done', 9999), m('blocked', 'blocked', 9999)], now);
    expect(ships.map((s) => s.id)).toEqual(['older', 'old']);
    expect(ships[0].ageMin).toBe(120);
  });
  it('keeps ships off the east shore of the coast island and caps the fleet', () => {
    const ships = layoutHarbor(Array.from({ length: 9 }, (_, i) => m(`s${i}`, 'working', 700 + i)), now);
    expect(ships).toHaveLength(MAX_SHIPS);
    for (const s of ships) { const [cx, cz] = islandById('coast').center; expect(Math.hypot(s.pos[0] - cx, s.pos[1] - cz)).toBeCloseTo(SEA_RADIUS); expect(s.pos[0]).toBeGreaterThan(cx); }
  });
});
