import { describe, expect, it } from 'vitest';
import { MAX_BUBBLE, splitBubbles, typingDelay } from './chat-bubbles';

describe('splitBubbles', () => {
  it('keeps a short reply as one bubble', () => {
    expect(splitBubbles('All clear.')).toEqual(['All clear.']);
  });
  it('groups at most two sentences per bubble', () => {
    expect(splitBubbles('One. Two. Three. Four. Five.')).toEqual(['One. Two.', 'Three. Four.', 'Five.']);
  });
  it('splits on lines', () => {
    expect(splitBubbles('First line\n\nSecond line')).toEqual(['First line', 'Second line']);
  });
  it('never exceeds the max length, even for one huge sentence or word', () => {
    const long = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
    const parts = splitBubbles(long);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= MAX_BUBBLE)).toBe(true);
    expect(parts.join(' ')).toBe(long);
    expect(splitBubbles('x'.repeat(300)).every((p) => p.length <= MAX_BUBBLE)).toBe(true);
  });
  it('splits a real order reply into several bubbles', () => {
    const reply = 'Got it. Lead Cody owns this (r-12). I split it into 3 parts: Plan → A; Build → B; Test → C. Research starts with your TikTok saves, then peer review; nothing ships until it passes the review gate.';
    const parts = splitBubbles(reply);
    expect(parts.length).toBeGreaterThanOrEqual(2);
    expect(parts.every((p) => p.length <= MAX_BUBBLE)).toBe(true);
  });
  it('returns nothing for blank text', () => {
    expect(splitBubbles('  \n ')).toEqual([]);
  });
  it('typing delay is short and bounded', () => {
    expect(typingDelay('hi')).toBeLessThan(600);
    expect(typingDelay('x'.repeat(500))).toBeLessThanOrEqual(1100);
  });
  it('does not split inside dotted names or numbers', () => {
    expect(splitBubbles('The `school.report_freshness` task is stuck on qwen3.5 runners.')).toEqual(['The `school.report_freshness` task is stuck on qwen3.5 runners.']);
  });
});
