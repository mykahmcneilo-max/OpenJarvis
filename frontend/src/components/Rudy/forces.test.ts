import { describe, expect, it } from 'vitest';
import { buildForces, type ForceTeam } from './forces';

const teams: ForceTeam[] = [
  { id: 'command', name: 'Command', members: [
    { name: 'Zack.1', kind: 'claude', model: 'Claude', missions: [], usage: { local_tokens: null, premium_calls: null, limit_pct_used: { five_hour: 41, weekly: null } } },
    { name: 'Cody.1', kind: 'codex', model: 'Codex', missions: [{}], usage: { local_tokens: null, premium_calls: null, limit_pct_used: { five_hour: null, weekly: 99 } } },
  ] },
  { id: 'intel', name: 'Intelligence', members: [
    { name: 'intel-2', kind: 'local', model: 'qwen2.5:7b', missions: [], usage: { local_tokens: 100, premium_calls: 0, limit_pct_used: null } },
    { name: 'scout-1', kind: 'local', model: 'qwen2.5:7b', missions: [{}, {}], usage: { local_tokens: 50, premium_calls: 0, limit_pct_used: null } },
    { name: 'intel-3', kind: 'local', model: 'qwen3.5:9b', missions: [], usage: { local_tokens: 500, premium_calls: 0, limit_pct_used: null } },
    { name: 'Watch Officer', kind: 'script', model: null, missions: [{}] },
  ] },
];

describe('allied forces', () => {
  it('groups units by engine with real totals, subscriptions first', () => {
    const forces = buildForces(teams);
    expect(forces.map((f) => f.label)).toEqual(['Claude', 'Codex', 'qwen3.5:9b', 'qwen2.5:7b', 'Scripts']);
    const qwen7 = forces.find((f) => f.label === 'qwen2.5:7b')!;
    expect(qwen7).toMatchObject({ tokens: 150, premiumCalls: 0 });
    expect(qwen7.units).toEqual([{ name: 'intel-2', team: 'Intelligence', missions: 0 }, { name: 'scout-1', team: 'Intelligence', missions: 2 }]);
    expect(forces[0]).toMatchObject({ fiveHour: 41, weekly: null, tokens: null });
    expect(forces[1]).toMatchObject({ weekly: 99 });
  });

  it('keeps missing usage unreported instead of zero', () => {
    const scripts = buildForces(teams).find((f) => f.id === 'script')!;
    expect(scripts.tokens).toBeNull();
  });
});
