import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './AppRoutes';
import { RudyNavigation } from './components/Sidebar/RudyNavigation';

vi.mock('./components/Layout', async () => {
  const { Outlet } = await import('react-router');
  return { Layout: Outlet };
});
vi.mock('./pages/ChatPage', () => ({ ChatPage: () => <h1>OpenJarvis chat</h1> }));
vi.mock('./pages/DashboardPage', () => ({ DashboardPage: () => <h1>Dashboard</h1> }));
vi.mock('./pages/SettingsPage', () => ({ SettingsPage: () => <h1>Settings</h1> }));
vi.mock('./pages/GetStartedPage', () => ({ GetStartedPage: () => <h1>Get Started</h1> }));
vi.mock('./pages/AgentsPage', () => ({ AgentsPage: () => <h1>Agents</h1> }));
vi.mock('./pages/LogsPage', () => ({ LogsPage: () => <h1>Logs</h1> }));
vi.mock('./pages/DataSourcesPage', () => ({ DataSourcesPage: () => <h1>Data Sources</h1> }));
vi.mock('./pages/RudyCommandPage', () => ({ RudyCommandPage: () => <h1>Legacy RUDY overview</h1> }));
vi.mock('./pages/RudyOperationsPage', () => ({
  RudyOperationsPage: ({ view }: { view: string }) => <h1>{view}</h1>,
}));

function route(path: string, rudyBuild: boolean) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}><AppRoutes rudyBuild={rudyBuild} /></MemoryRouter>,
  );
}

describe('desktop routes', () => {
  it.each([
    ['/', 'command'], ['/rudy', 'command'],
  ])('renders %s in a RUDY build', (path, view) => {
    expect(route(path, true)).toContain(`<h1>${view}</h1>`);
  });

  // User 2026-12-15: "no button should lead to a dashboard ... everything should be in a bubble".
  it.each(['/missions', '/intelligence', '/settings', '/chat', '/data-sources', '/agents'])(
    'sends %s back to the town (opened as a bubble) in a RUDY build', (path) => {
      expect(route(path, true)).not.toContain('<h1>');
    });

  // User 2026-12-14: the RUDY app drops pages they don't use (zeroed telemetry, empty logs, upstream onboarding).
  it.each(['/dashboard', '/logs', '/get-started'])('has no %s page in a RUDY build', (path) => {
    expect(route(path, true)).not.toContain('<h1>');
  });

  it('keeps the original home and RUDY overview in standard builds', () => {
    expect(route('/', false)).toContain('<h1>OpenJarvis chat</h1>');
    expect(route('/rudy', false)).toContain('<h1>Legacy RUDY overview</h1>');
    expect(route('/missions', false)).toBe('');
    expect(route('/intelligence', false)).toBe('');
  });

  it('exposes four primary destinations and puts inherited pages under More', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/rudy']}><RudyNavigation /></MemoryRouter>,
    );
    const primary = html.match(/<nav[^>]*aria-label="Main navigation"[^>]*>(.*?)<\/nav>/)?.[1];
    expect([...primary!.matchAll(/href="([^"]+)"/g)].map((match) => match[1]))
      .toEqual(['/', '/missions', '/intelligence', '/settings']);
    expect(primary).toMatch(/aria-current="page"[^>]*>.*?Command<\/a>/);
    expect(html).toMatch(/<summary[^>]*>More<\/summary>/);
    for (const path of ['/chat', '/data-sources', '/agents']) {
      expect(html.split('</summary>')[1]).toContain(`href="${path}"`);
    }
    for (const path of ['/dashboard', '/logs', '/get-started']) expect(html).not.toContain(`href="${path}"`);
  });
});
