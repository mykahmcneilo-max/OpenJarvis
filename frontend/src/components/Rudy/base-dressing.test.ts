import { describe, expect, it } from 'vitest';
import { basePieces } from './RudyBaseDressing';
import type { Structure } from './world-layout';

const st = (id: string, kind: Structure['kind'], pos: [number, number], active = 0): Structure =>
  ({ id, label: id, kind, pos, officer: 'General', active });

describe('basePieces', () => {
  const pieces = basePieces([st('hq', 'command', [0, 0]), st('school', 'barracks', [0, -11.5], 4)]);
  it('rings HQ with concrete barriers and leaves one gate gap', () => {
    const hq = pieces.filter((p) => p.key.startsWith('hq-'));
    expect(hq).toHaveLength(5);
    expect(hq.every((p) => p.mil === 'barrier_large')).toBe(true);
    expect(hq.some((p) => p.key === 'hq-w1')).toBe(false);
  });
  it('digs sandbag trenches at each station and dresses it with four props inside the line', () => {
    const school = pieces.filter((p) => p.key.startsWith('school-'));
    expect(school.filter((p) => p.mil === 'sack_trench_small')).toHaveLength(3);
    const props = school.filter((p) => p.key.includes('-p'));
    expect(props).toHaveLength(4);
    for (const p of props) expect(Math.hypot(p.x - 0, p.z + 11.5)).toBeLessThan(4.4);
  });

  it('every generated prop position is finite', () => {
    for (const piece of pieces) {
      expect(Number.isFinite(piece.x)).toBe(true);
      expect(Number.isFinite(piece.z)).toBe(true);
    }
  });

  it('the same seed gives the same output', () => {
    const firstRun = basePieces([st('hq', 'command', [0, 0]), st('school', 'barracks', [0, -11.5], 4)]);
    const secondRun = basePieces([st('hq', 'command', [0, 0]), st('school', 'barracks', [0, -11.5], 4)]);
    expect(firstRun).toEqual(secondRun);
  });
});
