import { Link, useLocation } from 'react-router';
import {
  BarChart3, Bot, Database, LayoutDashboard, MessageSquare, Radar, Rocket, ScrollText, Settings,
} from 'lucide-react';

const mainViews = [
  { path: '/', label: 'Command', icon: LayoutDashboard },
  { path: '/missions', label: 'Missions', icon: ScrollText },
  { path: '/intelligence', label: 'Intelligence', icon: Radar },
  { path: '/settings', label: 'Settings', icon: Settings },
];

const moreViews = [
  { path: '/chat', label: 'Chat', icon: MessageSquare },
  { path: '/dashboard', label: 'Dashboard', icon: BarChart3 },
  { path: '/agents', label: 'Agents', icon: Bot },
  { path: '/logs', label: 'Logs', icon: ScrollText },
  { path: '/data-sources', label: 'Data Sources', icon: Database },
  { path: '/get-started', label: 'Get Started', icon: Rocket },
];

function ViewLinks({ views }: { views: typeof mainViews }) {
  const { pathname } = useLocation();
  const currentPath = pathname === '/rudy' ? '/' : pathname;
  return views.map(({ path, label, icon: Icon }) => {
    const active = currentPath === path;
    return (
      <Link key={path} to={path} aria-current={active ? 'page' : undefined}
        className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] ${active
          ? 'bg-[var(--color-accent-subtle)] font-medium text-[var(--color-text)]'
          : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)]'}`}>
        <Icon size={16} aria-hidden="true" />
        {label}
      </Link>
    );
  });
}

export function RudyNavigation() {
  const { pathname } = useLocation();
  return (
    <div className="space-y-2 border-t border-[var(--color-border)] px-2 pb-3 pt-2">
      <nav aria-label="Main navigation" className="flex flex-col gap-0.5">
        <ViewLinks views={mainViews} />
      </nav>
      <details key={pathname} open={moreViews.some(({ path }) => path === pathname) || undefined}>
        <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)] focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]" aria-label="More views">More</summary>
        <nav aria-label="More OpenJarvis views" role="navigation" className="ml-3 flex flex-col gap-0.5">
          <ViewLinks views={moreViews} />
        </nav>
      </details>
    </div>
  );
}
