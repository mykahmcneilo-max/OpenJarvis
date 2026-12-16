import { describe, expect, it } from 'vitest';
import { ago, botName, jobName, plainBlocker, plainResult } from './plain-names';
import { crew } from '../components/Rudy/town-plan';

describe('plain names (user: "extremely user friendly", no .next_ code names)', () => {
  it('names jobs and bots in everyday words', () => {
    expect(jobName('calendar.next_events')).toBe('Checking your calendar');
    expect(jobName('calendar.next_events', true)).toBe('Checked your calendar');
    expect(jobName('brand.new_job')).not.toMatch(/[._]/);
    expect(botName('ops-runner-03')).toBe('Runner 3');
    expect(botName('school-1 (assignments)')).toBe('School bot 1');
    expect(botName('3d-artist')).toBe('3D artist');
    expect(botName('tiktok-scout')).toBe('TikTok scout');
    expect(jobName('tiktok.check_saves')).toBe('Checking your TikTok saves');
  });
  it('turns results into sentences, not JSON', () => {
    expect(plainResult('reliability.jarvis_health', 200)).toBe('Jarvis is up and answering.');
    expect(plainResult('calendar.next_events', [])).toBe('Nothing coming up on your calendar.');
    expect(plainResult('local.task', 'C:\\x\\Pipeline\\A4 Recommend one.md')).toBe('Wrote a note: A4 Recommend one');
    expect(plainResult('school.assignments_due', { answer: 'Quiz 3 due Friday' })).toBe('Quiz 3 due Friday');
    expect(plainBlocker('Blocker: school heartbeat stale: Checked 2026-11-20T16:27:00-05:00')).toBe('School has not updated lately');
    expect(ago(Date.now() / 1000 - 44 * 60)).toBe('44 min ago');
  });
});

describe('town crew (user: "i want to see bots working")', () => {
  const now = Date.UTC(2026, 11, 16, 5, 0) ;
  const m = (id: string, worker: string, status: string, minsAgo: number) =>
    ({ id, worker, status, playbook: 'calendar.next_events', department: 'school', step: 0, total_steps: 1, updated: now / 1000 - minsAgo * 60 });
  it('draws one figure per bot from its latest job, and recent bots are on shift', () => {
    const bots = crew([m('a', 'ops-runner-01', 'done', 300), m('b', 'ops-runner-01', 'done', 20), m('c', 'ops-runner-02', 'done', 500)], now);
    expect(bots).toHaveLength(2);
    expect(bots[0]).toMatchObject({ id: 'b', status: 'working', onShift: true });
    expect(bots[1]).toMatchObject({ id: 'c', status: 'done' });
  });
});
