import { describe, expect, it } from 'vitest';
import { burstVelocity, fillBurst, introPose, newlyDone, tileTint } from './wow';

describe('wow helpers', () => {
  it('intro sweep ends exactly at home and starts higher and farther', () => {
    const home: [number, number, number] = [0, 44, 50];
    const end = introPose(1, home);
    end.forEach((v, i) => expect(v).toBeCloseTo(home[i], 5));
    const start = introPose(0, home);
    expect(start[1]).toBeGreaterThan(home[1]);
    expect(Math.hypot(start[0], start[2])).toBeGreaterThan(Math.hypot(home[0], home[2]));
  });
  it('tile tint is deterministic, varies, and tints the beach ring sandy', () => {
    expect(tileTint(2, 3, 5, 14)).toEqual(tileTint(2, 3, 5, 14));
    expect(tileTint(2, 3, 5, 14)).not.toEqual(tileTint(4, 1, 5, 14));
    const [r, , b] = tileTint(1, 1, 13, 14);
    expect(r).toBeGreaterThan(b);
  });
  it('flags only missions that just finished', () => {
    const prev = new Map([['a', 'working'], ['b', 'done']]);
    expect(newlyDone(prev, [{ id: 'a', status: 'done' }, { id: 'b', status: 'done' }, { id: 'c', status: 'done' }])).toEqual(['a']);
  });
  it('burst rises then settles at ground level without allocating', () => {
    const n = 8; const vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) vel.set(burstVelocity(i, n), i * 3);
    const out = new Float32Array(n * 3);
    fillBurst(out, vel, 0.3); expect(out[1]).toBeGreaterThan(0.3);
    fillBurst(out, vel, 3); expect(out[1]).toBeCloseTo(0.3, 5);
  });
});
