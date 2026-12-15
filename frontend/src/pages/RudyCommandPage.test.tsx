import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RudyCommandView } from './RudyCommandPage';

describe('RUDY Command', () => {
  it('shows mission position, completed progress and usage', () => {
    const html = renderToStaticMarkup(<RudyCommandView
      missions={{ data: [{ id: 'm1', playbook: 'brief', status: 'running', step: 1, total_steps: 4 }] }}
      report={{ data: { teams: [{ id: 'ops', name: 'Operations', member_count: 3 }],
        usage: { local_tokens: 12, premium_calls: null, preview_premium_calls: 0 } } }}
      org={{ data: { seats: [{ branch: 'Company', department: 'QA' }] } }}
    />);
    expect(html).toContain('Step 2 of 4');
    expect(html).toContain('25%');
    expect(html).toContain('Operations');
    expect(html).toContain('3 members');
    expect(html).toContain('Company / QA');
    expect(html).toContain('Unknown');
  });

  it('distinguishes empty results from unavailable feeds', () => {
    expect(renderToStaticMarkup(<RudyCommandView
      missions={{ data: [] }} report={{}} org={{}}
    />)).toContain('No missions yet.');
    const offline = renderToStaticMarkup(<RudyCommandView
      missions={{ unavailable: true }} report={{ unavailable: true }} org={{}}
    />);
    expect(offline).toContain('RUDY offline');
    expect(offline).toContain('Missions unavailable.');
  });
});
