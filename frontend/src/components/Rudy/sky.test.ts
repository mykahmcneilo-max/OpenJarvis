import { describe, expect, it } from 'vitest';
import { skyFor } from './rudy-3d-kit';

describe('sky: day/night from local time, weather from mission health', () => {
  it('follows the clock', () => {
    expect(skyFor(12, 0, 10).phase).toBe('day');
    expect(skyFor(19, 0, 10).phase).toBe('dusk');
    expect(skyFor(6, 0, 10).phase).toBe('dusk');
    expect(skyFor(2, 0, 10).phase).toBe('night');
  });

  it('is calm with no incidents, rains with some and storms with many', () => {
    expect(skyFor(12, 0, 10).weather).toBe('calm');
    expect(skyFor(12, 1, 10).weather).toBe('rain');
    expect(skyFor(12, 4, 10).weather).toBe('rain');
    expect(skyFor(12, 5, 12).weather).toBe('storm');
    expect(skyFor(12, 5, 40).weather).toBe('rain');
  });
});
