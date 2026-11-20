import { describe, expect, it } from 'vitest';
import { basePieces } from './RudyBaseDressing';
import type { Structure } from './world-layout';

const st = (id: string, kind: Structure['kind'], pos: [number, number], active = 0): Structure =>
  ({ id, label: id, kind, pos, officer: 'General', active });

describe('basePieces', () => {
  const pieces = basePieces([st('hq', 'command', [0, 0]), st('school', 'barracks', [0, -11.5], 4)]);
  it('rings HQ with a stone wall that has one gate', () => {
    const hq = pieces.filter((p) => p.key.startsWith('hq-'));
    expect(hq).toHaveLength(6);
    expect(hq.filter((p) => p.url.includes('gate'))).toHaveLength(1);
  });
  it('fences each station and dresses it with four props inside the fence', () => {
    const school = pieces.filter((p) => p.key.startsWith('school-'));
    expect(school.filter((p) => p.url.includes('fence'))).toHaveLength(6);
    const props = school.filter((p) => p.key.includes('-p'));
    expect(props).toHaveLength(4);
    for (const p of props) expect(Math.hypot(p.x - 0, p.z + 11.5)).toBeLessThan(4.4);
  });
});
