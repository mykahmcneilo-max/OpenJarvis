import { describe, expect, it } from 'vitest';
import type { RudyMission } from '../../lib/rudy-feed';
import { EMBASSY_RADIUS, embassyKind, layoutEmbassies, lineWidth } from './embassy-layout';
import type { Force } from './forces';
import type { Structure } from './world-layout';

const force = (id: string, units: string[], tokens: number | null): Force => ({
  id, label: id, engine: 'e', units: units.map((name) => ({ name, team: 't', missions: 1 })), tokens, premiumCalls: null, fiveHour: null, weekly: null,
});
const st = (id: string, pos: [number, number]): Structure => ({ id, label: id, kind: 'camp', pos, officer: 'General', active: 1 });
const m = (id: string, worker: string, department: string): RudyMission =>
  ({ id, playbook: 'p', status: 'working', step: 0, total_steps: 1, worker, department });

describe('layoutEmbassies', () => {
  const forces = [force('claude', ['zack'], 120000), force('local:qwen2.5-coder:14b', ['intel-3'], null)];
  const structures = [st('hq', [0, 0]), st('intelligence', [10, 0]), st('school', [0, -10])];
  const missions = [m('a', 'zack', 'hq'), m('b', 'intel-3', 'intelligence'), m('c', 'intel-3', 'intelligence'), m('d', 'nobody', 'school')];
  const { embassies, lines } = layoutEmbassies(forces, missions, structures);

  it('puts one embassy per force on the island edge', () => {
    expect(embassies.map((e) => e.kind)).toEqual(['claude', 'local']);
    for (const e of embassies) { expect(Math.hypot(...e.pos)).toBeCloseTo(EMBASSY_RADIUS); expect(e.pos[1]).toBeLessThan(0); }
  });
  it('draws one supply line per force and station actually used, none for unused stations', () => {
    expect(lines.map((l) => l.id).sort()).toEqual(['claude->hq', 'local:qwen2.5-coder:14b->intelligence']);
  });
  it('sizes lines by real usage and keeps unreported usage thin', () => {
    expect(lines.find((l) => l.from === 'claude')!.width).toBeGreaterThan(lines.find((l) => l.from !== 'claude')!.width);
    expect(lineWidth(null)).toBe(0.03);
    expect(lineWidth(1e12)).toBeLessThanOrEqual(0.14);
  });
  it('classifies engines', () => {
    expect(embassyKind('premium:anthropic/claude')).toBe('premium');
    expect(embassyKind('script')).toBe('script');
  });

  it('returns an empty result when there are zero embassies', () => {
    const { embassies, lines } = layoutEmbassies([], [], []);
    expect(embassies).toEqual([]);
    expect(lines).toEqual([]);
  });

  it('every returned position has finite numbers', () => {
    const { embassies, lines } = layoutEmbassies(forces, missions, structures);
    for (const e of embassies) {
      expect(Number.isFinite(e.pos[0])).toBe(true);
      expect(Number.isFinite(e.pos[1])).toBe(true);
    }
    for (const l of lines) {
      expect(Number.isFinite(l.width)).toBe(true);
    }
  });
});
