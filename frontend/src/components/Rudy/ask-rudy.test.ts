import { describe, expect, it } from 'vitest';
import type { RudyMission } from '../../lib/rudy-feed';
import { askRudy, ASK_LIMIT, departmentIn } from './ask-rudy';

const m = (id: string, status: string, department = 'school', playbook = 'school.assignments_due', updated = 0): RudyMission => ({
  id, playbook, status, step: 1, total_steps: 3, department, worker: `${department}-1`, updated,
});
const feed = [
  m('b1', 'blocked', 'reliability', 'fixture.blocked_demo', 10),
  m('w1', 'working', 'school'),
  m('d1', 'done', 'school', 'school.assignments_due', 5),
  m('d2', 'done', 'appdev', 'app.build', 9),
  m('q1', 'queued', 'intelligence', 'intel.scan'),
];

describe('Ask RUDY', () => {
  it('lists blocked missions for "what\'s stuck?"', () => {
    const r = askRudy("What's stuck?", feed);
    expect(r.matches.map((x) => x.id)).toEqual(['b1']);
    expect(r.answer).toMatch(/1 mission is blocked/);
  });

  it('says plainly when nothing is blocked in a department', () => {
    expect(askRudy('anything stuck in school?', feed)).toMatchObject({ answer: 'Nothing is blocked in School & Ops.', matches: [] });
  });

  it('returns finished missions newest first', () => {
    expect(askRudy('what finished?', feed).matches.map((x) => x.id)).toEqual(['d2', 'd1']);
  });

  it('summarises a department by name', () => {
    const r = askRudy("What's School doing?", feed);
    expect(r.answer).toBe('School & Ops has 1 open mission: 1 working.');
    expect(r.matches.map((x) => x.id)).toEqual(['w1']);
  });

  it('finds a mission by playbook words and admits when it finds none', () => {
    expect(askRudy('intel.scan', feed).matches.map((x) => x.id)).toEqual(['q1']);
    expect(askRudy('zebra', feed)).toMatchObject({ matches: [] });
    expect(askRudy('zebra', feed).answer).toMatch(/couldn't find/);
  });

  it('matches department words whole, not inside other words', () => {
    expect(departmentIn('red team status', feed)).toBe('redteam');
    expect(departmentIn('what happened', feed)).toBeNull();
  });

  it('never returns more than the limit', () => {
    const many = Array.from({ length: 20 }, (_, i) => m(`b${i}`, 'blocked'));
    expect(askRudy('stuck', many).matches).toHaveLength(ASK_LIMIT);
  });
});
