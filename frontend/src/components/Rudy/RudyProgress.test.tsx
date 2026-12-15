import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RudyProgress } from './RudyProgress';

const missions = [
  { id: 'aaaaaaaaaaaa', playbook: 'school.assignments_due', status: 'blocked', step: 0, total_steps: 2, department: 'school' },
  { id: 'bbbbbbbbbbbb', playbook: 'school.report', status: 'done', step: 1, total_steps: 2, department: 'school' },
];

describe('RudyProgress', () => {
  it('shows percent and counts but hides retry, cancel and stuck troubleshooting, with no code', () => {
    const html = renderToStaticMarkup(<RudyProgress missions={missions} onOpenMission={() => {}} onClose={() => {}} />);
    for (const text of ['50%', '1 done', '1 blocked', 'See last output', 'What these bots can do']) {
      expect(html).toContain(text);
    }
    for (const hidden of ['Stuck on', 'Retry', 'Cancel', 'Pause']) expect(html).not.toContain(hidden);
    expect(html).not.toContain('{"');
  });
});
