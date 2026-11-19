import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { IntelligencePanels, type IntelligenceSnapshot } from './RudyIntelligence';

const updated = '2026-11-19T14:00:00Z';
const note = (title: string, path: string) => ({ title, note: path, updated });
const snapshot: IntelligenceSnapshot = {
  research: [
    { name: 'TikTok Intel', picks: [note('New tool', 'Research/TikTok Intel/New tool.md')] },
    { name: 'Scout Feed', picks: [note('Design pick', 'Research/Scout Feed/Design pick.md')] },
  ],
  sources: [
    { name: 'Google Calendar', basis: 'Last completed sync', last_success: updated, note: null },
    { name: 'Scout Feed', basis: 'Latest pick update', last_success: null, note: null },
  ],
  school: { checked: updated, due: 0, report: note('Deadline report', 'Study/KSU/Deadline report.md'), tracker: null },
  calendar: { events: [{ title: 'Study session', start: updated }], note: note('Ops', 'Agents/Army/Ops.md') },
  reports: [note('Media & Org', 'Agents/Army/Media & Org.md')],
  evaluations: [note('Repo review', 'Research/AI Tooling/Repo review.md')],
};

describe('Intelligence panels', () => {
  const now = Date.parse('2026-11-19T15:30:00Z');

  it('renders all six sections with encoded Obsidian evidence links', () => {
    const html = renderToStaticMarkup(<IntelligencePanels feed={{ data: snapshot }} now={now} />);
    for (const title of ['Research feed', 'Source freshness', 'School status', 'Next calendar events',
      'Department reports', 'Repo evaluations']) {
      expect(html).toContain(`aria-label="${title}"`);
    }
    expect(html).toContain('1h ago');
    expect(html).toContain('No successful update recorded');
    expect(html).toContain('Assignments due (overdue and next 7 days) · 0');
    expect(html).toContain('Study session');
    for (const path of ['Research%2FTikTok%20Intel%2FNew%20tool.md', 'Research%2FScout%20Feed%2FDesign%20pick.md',
      'Study%2FKSU%2FDeadline%20report.md', 'Agents%2FArmy%2FOps.md',
      'Agents%2FArmy%2FMedia%20%26%20Org.md', 'Research%2FAI%20Tooling%2FRepo%20review.md']) {
      expect(html).toContain(`obsidian://open?vault=Jarvis%20Notes&amp;file=${path}`);
    }
  });

  it('keeps the last snapshot when offline and distinguishes missing calendar data', () => {
    const data = { ...snapshot, calendar: { ...snapshot.calendar, events: null } };
    const html = renderToStaticMarkup(<IntelligencePanels feed={{ data, unavailable: true }} now={now} />);
    expect(html).toContain('Showing the last snapshot');
    expect(html).toContain('Calendar index unavailable');
    expect(html).toContain('Repo review');
    expect(renderToStaticMarkup(<IntelligencePanels feed={{ unavailable: true }} now={now} />))
      .toContain('Intelligence sources unavailable');
  });
});
