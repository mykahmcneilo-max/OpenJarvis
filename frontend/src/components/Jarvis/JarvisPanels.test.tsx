import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../Chat/ChatArea', () => ({ ChatArea: () => <p>chat area</p> }));
vi.mock('../../pages/SettingsPage', () => ({ SettingsPage: () => <p>settings page</p> }));
vi.mock('../../pages/AgentsPage', () => ({ AgentsPage: () => <p>agents page</p> }));
vi.mock('../../pages/LogsPage', () => ({ LogsPage: () => <p>logs page</p> }));
vi.mock('../../pages/DataSourcesPage', () => ({ DataSourcesPage: () => <p>data sources page</p> }));
vi.mock('../../pages/DashboardPage', () => ({ DashboardPage: () => <p>dashboard page</p> }));
import { JarvisDock, JarvisMenuButtons, openJarvisPanel } from './JarvisPanels';
import { JarvisGlassPanel } from './JarvisGlassPanel';

describe('Jarvis glass panels', () => {
  it('lists only the useful entry points: chat, data sources, agents and status', () => {
    const html = renderToStaticMarkup(<JarvisDock />);
    for (const label of ['Jarvis chat', 'Data Sources', 'Agents', 'Status']) expect(html).toContain(label);
    expect(html).not.toContain('role="dialog"');
  });
  it('drops duplicate and empty panels (connectors, memory, settings, logs, dashboard)', () => {
    const html = renderToStaticMarkup(<JarvisDock />);
    for (const label of ['>Connectors<', '>Memory<', '>Settings<', '>Logs<', '>Dashboard<']) expect(html).not.toContain(label);
  });
  it('can hide its button row so only the bubbles stay (the island menu opens them)', () => {
    expect(renderToStaticMarkup(<JarvisDock buttons={false} />)).not.toContain('aria-label="Jarvis panels"');
  });
  it('opens missions and intelligence as bubbles, not pages', () => {
    const seen: unknown[] = [];
    const g = globalThis as unknown as { window?: unknown };
    const prev = g.window;
    const target = new EventTarget();
    g.window = target;
    target.addEventListener('jarvis-open-panel', (e) => seen.push((e as CustomEvent).detail));
    try { openJarvisPanel('missions'); openJarvisPanel('intelligence'); } finally { g.window = prev; }
    expect(seen).toEqual(['missions', 'intelligence']);
  });
  it('wraps content in a frosted dialog', () => {
    const html = renderToStaticMarkup(<JarvisGlassPanel title="Status" onClose={() => {}}><p>x</p></JarvisGlassPanel>);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('backdrop-blur');
    expect(html).toContain('Close Status');
  });
  it('offers every panel as a menu button for the 3D world menu', () => {
    const html = renderToStaticMarkup(<JarvisMenuButtons />);
    for (const label of ['Jarvis chat', 'Data Sources', 'Agents', 'Status']) expect(html).toContain(label);
  });
  it('opens a panel by dispatching the jarvis-open-panel event', () => {
    const seen: unknown[] = [];
    const g = globalThis as unknown as { window?: unknown };
    const prev = g.window;
    const target = new EventTarget();
    g.window = target;
    target.addEventListener('jarvis-open-panel', (e) => seen.push((e as CustomEvent).detail));
    try { openJarvisPanel('logs'); } finally { g.window = prev; }
    expect(seen).toEqual(['logs']);
  });
});
