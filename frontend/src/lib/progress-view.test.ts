import { describe, expect, it } from 'vitest';
import { currentStepText, divisionProgress, plainPlaybook } from './progress';
import { capabilitiesFor, capabilitiesForDivision } from './capabilities';
import { missionControls } from './progress-controls';

const m = (id: string, status: string, department: string | null = 'school') => ({ id, playbook: 'school.assignments_due', status, step: 1, total_steps: 3, department });

describe('divisionProgress', () => {
  it('counts per division and ignores cancelled in the percentage', () => {
    const [g] = divisionProgress([m('a', 'done'), m('b', 'running'), m('c', 'blocked'), m('d', 'cancelled'), m('e', 'queued')]);
    expect(g).toMatchObject({ total: 4, done: 1, running: 1, blocked: 1, waiting: 1, percent: 25 });
    expect(g.current?.id).toBe('b');
  });
  it('puts blocked divisions first and handles empty and unassigned', () => {
    const r = divisionProgress([m('a', 'done', 'x'), m('b', 'blocked', 'y'), m('c', 'done', null)]);
    expect(r.map((g) => g.id)).toEqual(['y', 'unassigned', 'x']);
    expect(divisionProgress([])).toEqual([]);
  });
});

describe('plain words', () => {
  it('turns playbook ids into readable text', () => {
    expect(plainPlaybook('school.assignments_due')).toBe('Found homework that is due');
    expect(plainPlaybook('calendar.next_events')).toBe('Checked your calendar');
    expect(currentStepText(m('a', 'running'))).toBe('Finding homework that is due (step 2 of 3)');
    expect(currentStepText(m('a', 'blocked'))).toContain('Stuck finding homework');
    for (const p of ['calendar.next_events', 'some.new_thing']) expect(plainPlaybook(p)).not.toMatch(/[._]/);
  });
});

describe('capabilities and controls', () => {
  const teams = [{ id: 'scouts', name: 'Scouts', members: [{ name: 'scout-1', kind: 'local', model: 'qwen2.5:7b', missions: [1] }, { name: 'S', kind: 'script' }] }];
  it('describes bots without inventing fields', () => {
    const caps = capabilitiesFor(teams);
    expect(caps[0]).toMatchObject({ model: 'qwen2.5:7b', status: 'Busy · 1 job' });
    expect(caps[1]).toMatchObject({ model: 'No model', status: 'Ready' });
    expect(capabilitiesForDivision(caps, 'scouts')).toHaveLength(2);
  });
  it('offers retry only when blocked, cancel while live, pause as coming soon', () => {
    const c = Object.fromEntries(missionControls('blocked').map((x) => [x.id, x]));
    expect(c.retry.enabled && c.cancel.enabled).toBe(true);
    expect(c.pause).toMatchObject({ enabled: false, note: 'coming soon' });
    expect(missionControls('done').every((x) => !x.enabled)).toBe(true);
    expect(missionControls('running', true)[2].id).toBe('resume');
  });
});
