import { describe, expect, it } from 'vitest';
import { isOrder } from './RudyAskWidget';

const none = { answer: '', matches: [] };
const some = { answer: '', matches: [{ id: 'm1' }] } as unknown as Parameters<typeof isOrder>[1];

describe('isOrder', () => {
  it('treats commands as orders even when missions match', () => {
    expect(isOrder('Make the battle map districts feel busier using ideas from my TikTok saves', some)).toBe(true);
    expect(isOrder('please research tools for animation', some)).toBe(true);
  });
  it('keeps questions and short lookups as questions', () => {
    expect(isOrder("What's stuck?", none)).toBe(false);
    expect(isOrder('school', none)).toBe(false);
    expect(isOrder('jarvis health status today', some)).toBe(false);
  });
});
