import { describe, expect, it } from 'vitest';
import { districtLayout } from './RudyWorld3D';
import type { Structure } from './world-layout';

const st = (id: string, officer: string, kind: Structure['kind'] = 'camp'): Structure => ({ id, label: id, kind, pos: [5, 5], officer, active: 0 });

describe('districtLayout', () => {
  const all = [st('hq', 'Zack.1 · HQ', 'command'), st('rel', 'Cody.1 · CW5'), st('ops', 'Cody.1 · CW5'), st('app', 'Cody.2 · CTO'), st('fin', 'CEO'), st('intel', 'General')];
  const pos = districtLayout(all);
  const dist = (a: string, b: string) => Math.hypot(pos.get(a)![0] - pos.get(b)![0], pos.get(a)![1] - pos.get(b)![1]);
  it('keeps HQ at the centre and places every station', () => {
    expect(pos.get('hq')).toEqual([0, 0]);
    expect(pos.size).toBe(all.length);
  });
  it('clusters a division together and keeps divisions apart', () => {
    expect(dist('rel', 'ops')).toBeLessThan(20);
    expect(dist('rel', 'app')).toBeGreaterThan(25);
    expect(dist('fin', 'intel')).toBeGreaterThan(25);
  });

  it('returns an empty map for an empty list of structures', () => {
    const emptyPos = districtLayout([]);
    expect(emptyPos.size).toBe(0);
  });

  it('places a single structure without NaN', () => {
    const singlePos = districtLayout([st('single', 'Officer')]);
    const position = singlePos.get('single');
    expect(position).toBeDefined();
    expect(Number.isFinite(position![0])).toBe(true);
    expect(Number.isFinite(position![1])).toBe(true);
  });
});
