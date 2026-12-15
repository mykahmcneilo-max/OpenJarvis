import { describe, expect, it } from 'vitest';
import { groupMatches, isOrder } from './RudyAskWidget';

const none = { answer: '', matches: [] };
const some = { answer: '', matches: [{ id: 'm1' }] } as unknown as Parameters<typeof isOrder>[1];

describe('isOrder', () => {
  it('treats commands as orders even when missions match', () => {
    expect(isOrder('Make the battle map districts feel busier using ideas from my TikTok saves', some)).toBe(true);
    expect(isOrder('please research tools for animation', some)).toBe(true);
  });
  it('treats ordinary chat as chat, not as a work order', () => {
    expect(isOrder('tell me a joke about soldiers', none)).toBe(false);
    expect(isOrder('find my next class time', none)).toBe(false);
    expect(isOrder('give me a summary of today', none)).toBe(false);
  });
  it('keeps questions and short lookups as questions', () => {
    expect(isOrder("What's stuck?", none)).toBe(false);
    expect(isOrder('school', none)).toBe(false);
    expect(isOrder('jarvis health status today', some)).toBe(false);
  });
});

describe('groupMatches', () => {
  it('folds identical jobs into one button with a count', () => {
    const m = (id: string, playbook: string, status: string) => ({ id, playbook, status });
    const out = groupMatches([m('a', 'school.report_freshness', 'blocked'), m('b', 'school.report_freshness', 'blocked'), m('c', 'intel.scout', 'done')]);
    expect(out.map((g) => [g.m.playbook, g.count])).toEqual([['school.report_freshness', 2], ['intel.scout', 1]]);
  });
});
