import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RudyMissionInspectorView, RudyWorkerList } from './RudyWorkers';
import type { RudyMission, RudyMissionDetail } from '../../lib/rudy-feed';
import { RudyMissionBoard } from '../../pages/RudyOperationsPage';

const mission: RudyMission = {
  id: '000000000001', playbook: 'school.assignments_due', department: 'school',
  worker: 'School worker', status: 'blocked', step: 1, total_steps: 3,
};
const detail: RudyMissionDetail = {
  step: 1,
  playbook_steps: ['Read report', 'Check source dates', 'Summarize'],
  result: { blocker: 'School report is stale' },
  events: [{ id: 1, kind: 'blocked', detail: { step: 'Check source dates', evidence: 'Source date was missing' } }],
};

describe('RUDY floor worker list', () => {
  it('renders the motion-free floor fallback with all assignments', () => {
    const missions = Array.from({ length: 41 }, (_, index) => ({
      ...mission, id: String(index), worker: `Worker ${index + 1}`,
    }));
    const html = renderToStaticMarkup(<RudyMissionBoard view="command" missions={missions} />);
    expect(html).toContain('Worker list · reduced motion');
    expect(html).toContain('Worker 41');
    expect(html).not.toContain('<canvas');
  });

  it('renders each assignment as a keyboard-focusable button with status and progress', () => {
    const html = renderToStaticMarkup(
      <RudyWorkerList missions={[mission]} selectedId={mission.id} onSelect={() => {}} />,
    );
    const row = html.match(/<button[^>]*>.*?<\/button>/)?.[0];
    expect(row).toContain('type="button"');
    expect(row).toContain('aria-pressed="true"');
    expect(row).toContain('aria-controls="rudy-mission-inspector"');
    for (const text of ['homework that is due', 'School &amp; Ops', 'Stuck', 'Step 2 of 3']) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain('school.assignments_due');
  });

  it('shows plain words in the town, with no code names or technical sections', () => {
    const html = renderToStaticMarkup(<RudyMissionInspectorView mission={mission} detail={{ data: detail }} />);
    for (const text of ['Job', 'homework that is due', 'Next step']) expect(html).toContain(text);
    for (const text of ['school.assignments_due', 'Evidence', 'Diagnose']) expect(html).not.toContain(text);
  });

  it('keeps assignment, evidence and next step for operators', () => {
    const html = renderToStaticMarkup(
      <RudyMissionInspectorView mission={mission} detail={{ data: detail }} operator />,
    );
    for (const text of ['Assignment', 'school.assignments_due', 'Evidence', 'Source date was missing',
      'Next step', 'Check source dates', 'School report is stale', 'Diagnose']) {
      expect(html).toContain(text);
    }
  });
});
