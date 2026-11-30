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
  it('lists chat, connectors, status and memory entry points', () => {
    const html = renderToStaticMarkup(<JarvisDock />);
    for (const label of ['Jarvis chat', 'Connectors', 'Status', 'Memory']) expect(html).toContain(label);
    expect(html).not.toContain('role="dialog"');
  });
  it('lists settings, agents, logs, data sources and dashboard entry points', () => {
    const html = renderToStaticMarkup(<JarvisDock />);
    for (const label of ['Settings', 'Agents', 'Logs', 'Data Sources', 'Dashboard']) expect(html).toContain(label);
  });
  it('wraps content in a frosted dialog', () => {
    const html = renderToStaticMarkup(<JarvisGlassPanel title="Status" onClose={() => {}}><p>x</p></JarvisGlassPanel>);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('backdrop-blur');
    expect(html).toContain('Close Status');
  });
  it('offers every panel as a menu button for the 3D world menu', () => {
    const html = renderToStaticMarkup(<JarvisMenuButtons />);
    for (const label of ['Jarvis chat', 'Connectors', 'Status', 'Memory', 'Settings', 'Agents', 'Logs', 'Data Sources', 'Dashboard']) expect(html).toContain(label);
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
