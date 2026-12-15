import { describe, expect, it } from 'vitest';
import type { RudyMission } from '../../lib/rudy-feed';
import { isFixture, stuckHistogram } from './RudyAlertCard';

const NOW = 1_800_000_000;
const blocked = (id: string, hoursAgo: number | null, playbook = 'school.x'): RudyMission => ({
  id, playbook, status: 'blocked', step: 0, total_steps: 1, ...(hoursAgo === null ? {} : { updated: NOW - hoursAgo * 3600 }),
});

describe('incident alert', () => {
  it('buckets blocked missions by when they last changed, oldest slot first, now last', () => {
    const bars = stuckHistogram([blocked('a', 0.5), blocked('b', 1.5), blocked('c', 5), blocked('d', 40), blocked('e', null)], NOW);
    expect(bars).toHaveLength(12);
    expect(bars[11]).toBe(2);
    expect(bars[9]).toBe(1);
    expect(bars[0]).toBe(1);
    expect(bars.reduce((a, b) => a + b, 0)).toBe(4);
  });

  it('labels fixtures as demo', () => {
    expect(isFixture(blocked('f', 1, 'fixture.blocked_demo'))).toBe(true);
    expect(isFixture(blocked('r', 1))).toBe(false);
  });
});
