import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RudyMissionInspectorView, RudyWorkerList } from './RudyWorkers';
import { runMissionAction } from '../../lib/rudy-feed';

const mission = {
  id: 'abcdef012345', playbook: 'school.assignments_due', worker: 'School worker',
  status: 'blocked', step: 1, total_steps: 3,
};

describe('RUDY Missions', () => {
  it('shows the owner and API step count in the mission list', () => {
    const html = renderToStaticMarkup(<RudyWorkerList missions={[mission]} label="Missions"
      selectedId={null} onSelect={() => {}} />);
    expect(html).not.toContain('school.assignments_due');
    expect(html).toContain('School worker');
    expect(html).toContain('Step 2 of 3');
  });

  it('shows dependencies, result provenance and an interrupted-step approval', () => {
    const html = renderToStaticMarkup(<RudyMissionInspectorView mission={mission} operator
      detail={{ data: {
        step: 1, playbook_steps: ['Read', 'Verify', 'Summarize'], events: [],
        dependencies: ['School tracker'], approvals_needed: ['Check source freshness'],
        result: { output: 'Assignments', source: 'School tracker', date: '2026-11-19' },
        ambiguous: true, operator_actions: ['cancel', 'retry'],
      } }} />);
    for (const label of ['Owner', 'Step 2 of 3', 'Dependencies', 'School tracker',
      'Assignments', 'Source', '2026-11-19', 'Approvals needed', 'Check source freshness',
      'It ran, continue', 'Run it again', 'needs backend M3A']) {
      expect(html).toContain(label);
    }
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Choose approved fallback/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Retry failed step/);
  });

  it('requires confirmation before fetching a cancel token or sending a POST', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const confirm = vi.fn(() => false);
    expect(await runMissionAction(mission.id, 'cancel', undefined, confirm, fetcher)).toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('posts the preview retry payload with the current RUDY token', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ token: 'test-token' }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    await expect(runMissionAction(mission.id, 'retry', 'done', vi.fn(), fetcher)).resolves.toBe(true);
    expect(fetcher.mock.calls[0]?.[0]).toMatch(/\/v1\/rudy\/command\/operator-token$/);
    expect(fetcher.mock.calls[1]).toEqual([
      'http://127.0.0.1:8000/v1/rudy/missions/abcdef012345/retry',
      expect.objectContaining({
        method: 'POST', body: '{"resolve":"done"}',
        headers: { 'Content-Type': 'application/json', 'X-RUDY-Token': 'test-token' },
      }),
    ]);
  });
});
