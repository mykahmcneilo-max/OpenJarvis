import { describe, expect, it } from 'vitest';
import { DESK_COL, DESK_FRONT, WANDER_MAX, WANDER_MIN, deskSlot, lingerSeconds, spatialMode, wanderPoint } from './spatial-state';

describe('spatial states', () => {
  it('working bots sit at their desk, idle ones wander, finished ones stand still', () => {
    expect(spatialMode('working')).toBe('desk');
    expect(spatialMode('queued')).toBe('wander');
    expect(spatialMode('waiting')).toBe('wander');
    expect(spatialMode('done')).toBe('still');
    expect(spatialMode('cancelled')).toBe('still');
    expect(spatialMode('working', true)).toBe('still');
  });

  it('wander spots stay near the desk and are deterministic', () => {
    for (let n = 0; n < 20; n++) {
      const p = wanderPoint([10, -4], 'bot-7', n);
      const d = Math.hypot(p[0] - 10, p[1] + 4);
      expect(d).toBeGreaterThanOrEqual(WANDER_MIN - 1e-9);
      expect(d).toBeLessThanOrEqual(WANDER_MAX + 1e-9);
      expect(wanderPoint([10, -4], 'bot-7', n)).toEqual(p);
    }
    expect(wanderPoint([1, 2], 'a', 0)).not.toEqual(wanderPoint([1, 2], 'a', 1));
  });

  it('falls back to the post when no spot is on land', () => {
    expect(wanderPoint([3, 4], 'x', 0, () => false)).toEqual([3, 4]);
  });

  it('lingers 3-7 seconds', () => {
    for (let n = 0; n < 30; n++) {
      const s = lingerSeconds('bot', n);
      expect(s).toBeGreaterThanOrEqual(3);
      expect(s).toBeLessThan(7);
    }
  });
});

describe('desk blocks', () => {
  it('gives every bot its own desk with a walkway between neighbours', () => {
    const n = 23;
    const slots = Array.from({ length: n }, (_, i) => deskSlot([50, 20], 0.7, i, n));
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      expect(Math.hypot(slots[a].pos[0] - slots[b].pos[0], slots[a].pos[1] - slots[b].pos[1])).toBeGreaterThanOrEqual(DESK_COL - 1e-9);
    }
  });

  it('puts desks in front of the station, every seat facing it', () => {
    const { pos, facing } = deskSlot([0, 0], Math.PI / 2, 0, 1); // desks go out along +z
    expect(pos[0]).toBeCloseTo(0);
    expect(pos[1]).toBeCloseTo(DESK_FRONT);
    // yaw pointing back toward -z
    expect(Math.sin(facing)).toBeCloseTo(0);
    expect(Math.cos(facing)).toBeCloseTo(-1);
  });
});
