import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RudyProgress } from './RudyProgress';

const missions = [
  { id: 'aaaaaaaaaaaa', playbook: 'school.assignments_due', status: 'blocked', step: 0, total_steps: 2, department: 'school' },
  { id: 'bbbbbbbbbbbb', playbook: 'school.report', status: 'done', step: 1, total_steps: 2, department: 'school' },
];

describe('RudyProgress', () => {
  it('shows percent, plain words and controls, with coming-soon ones disabled and no code', () => {
    const html = renderToStaticMarkup(<RudyProgress missions={missions} onOpenMission={() => {}} onClose={() => {}} />);
    for (const text of ['50%', '1 done', '1 blocked', 'Stuck on School: assignments due', 'Retry', 'Pause (coming soon)', 'See last output', 'What these bots can do']) {
      expect(html).toContain(text);
    }
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Pause/);
    expect(html).not.toContain('{"');
  });
});
