import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Activity, Bot, Brain, Database, MessageSquare } from 'lucide-react';
import { ChatArea } from '../Chat/ChatArea';
import {
  checkHealth, fetchManagedAgents, getMemoryStats, searchMemory,
  type MemorySearchResult, type MemoryStats,
} from '../../lib/api';
import { listConnectors } from '../../lib/connectors-api';
import type { ConnectorInfo } from '../../types/connectors';
import { SettingsPage } from '../../pages/SettingsPage';
import { AgentsPage } from '../../pages/AgentsPage';
import { LogsPage } from '../../pages/LogsPage';
import { DataSourcesPage } from '../../pages/DataSourcesPage';
import { DashboardPage } from '../../pages/DashboardPage';
import { glassControl, glassMuted, JarvisGlassPanel } from './JarvisGlassPanel';
import { RudyMissionBoard } from '../../pages/RudyOperationsPage';
import { RudyIntelligence } from '../Rudy/RudyIntelligence';
import { useRudyFeed, type RudyMission } from '../../lib/rudy-feed';

/** Missions as a bubble over the island (user 2026-12-14: "no dashboards, I like the bubble opening over the island"). */
function MissionsPanel() {
  const feed = useRudyFeed<RudyMission[]>('missions', 3000);
  if (!feed.data) return <p className="p-5">{feed.unavailable ? 'Mission feed unavailable.' : 'Loading missions…'}</p>;
  // The built-in blocked demo (fixture.*) is for tests; listing it first made it look like real stuck work.
  const real = feed.data.filter((m) => !m.playbook.startsWith('fixture.'));
  return <div className="p-4"><RudyMissionBoard view="missions" missions={real} /></div>;
}

import { dockListening, JARVIS_OPEN_EVENT as OPEN_EVENT, openJarvisPanel, type JarvisPanelId } from '../../lib/jarvis-panel-event';

export { openJarvisPanel, type JarvisPanelId };

const buttons: { id: JarvisPanelId; label: string; icon: typeof Brain }[] = [
  // User 2026-12-14: only what's useful. Connectors and Memory are tabs inside Data Sources; Settings is
  // already under "Go to"; Logs was always empty; Dashboard showed zeroed power telemetry.
  { id: 'chat', label: 'Jarvis chat', icon: MessageSquare },
  { id: 'datasources', label: 'Data Sources', icon: Database },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'status', label: 'Status', icon: Activity },
];

function useLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; error?: boolean }>({});
  useEffect(() => {
    let active = true;
    load().then((data) => active && setState({ data })).catch(() => active && setState({ error: true }));
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return state;
}

export function ConnectorsPanel() {
  const { data, error } = useLoad<ConnectorInfo[]>(listConnectors);
  if (error) return <p className={`${glassMuted} p-5`}>Connectors are not available right now.</p>;
  if (!data) return <p className={`${glassMuted} p-5`}>Loading connectors…</p>;
  if (!data.length) return <p className={`${glassMuted} p-5`}>No connectors set up yet.</p>;
  return (
    <ul aria-label="Connectors" className="divide-y divide-white/15">
      {data.map((c) => (
        <li key={c.connector_id} className="flex items-center justify-between gap-3 px-5 py-3">
          <span className="font-medium">{c.display_name}</span>
          <span className={glassMuted}>
            {c.connected ? `Connected${c.documents ? ` · ${c.documents} documents` : ''}` : 'Not connected'}
          </span>
        </li>
      ))}
    </ul>
  );
}

type StatusData = { online: boolean; agents: number | null; memory: MemoryStats | null };

async function loadStatus(): Promise<StatusData> {
  const online = await checkHealth().catch(() => false);
  const [agents, memory] = await Promise.all([
    fetchManagedAgents().then((list) => list.filter((a) => a.status === 'running').length).catch(() => null),
    getMemoryStats().catch(() => null),
  ]);
  return { online, agents, memory };
}

/** Plain health summary. Raw errors, traces and diagnostics stay on the full Settings and Logs pages. */
export function StatusPanel() {
  const { data, error } = useLoad(loadStatus);
  if (error) return <p className={`${glassMuted} p-5`}>Status is not available right now.</p>;
  if (!data) return <p className={`${glassMuted} p-5`}>Checking Jarvis…</p>;
  const rows: [string, string][] = [
    ['Jarvis', data.online ? 'Online' : 'Offline'],
    ['Agents running', data.agents === null ? 'Unknown' : String(data.agents)],
    ['Memory entries', data.memory ? String(data.memory.entries) : 'Unknown'],
  ];
  return (
    <dl aria-label="Jarvis status" className="divide-y divide-white/15">
      {rows.map(([name, value]) => (
        <div key={name} className="flex justify-between px-5 py-3">
          <dt className={glassMuted}>{name}</dt><dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function MemoryPanel() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MemorySearchResult[] | null>(null);
  const [failed, setFailed] = useState(false);
  async function search(event: FormEvent) {
    event.preventDefault();
    if (!query.trim()) return;
    setFailed(false);
    try { setResults(await searchMemory(query.trim(), 8)); } catch { setFailed(true); setResults(null); }
  }
  return (
    <div className="space-y-3 p-5">
      <form onSubmit={search} className="flex gap-2">
        <input aria-label="Search memory" value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder="Search what Jarvis remembers"
          className="min-w-0 flex-1 rounded-lg border border-white/30 bg-white/10 px-3 py-1.5 text-sm text-white placeholder:text-white/50" />
        <button type="submit" className={glassControl}>Search</button>
      </form>
      {failed && <p className={glassMuted}>Memory search is not available right now.</p>}
      {results && !results.length && <p className={glassMuted}>Nothing found.</p>}
      {results && results.length > 0 && (
        <ul aria-label="Memory results" className="space-y-2">
          {results.map((r, i) => (
            <li key={i} className="rounded-xl border border-white/20 bg-white/10 p-3 text-sm">{r.content}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Existing app pages keep their own (light) theme, so they sit on a solid sheet inside the glass frame. */
function PagePanel({ children }: { children: ReactNode }) {
  return <div className="h-[75vh] overflow-y-auto bg-[var(--color-bg)] text-[var(--color-text)]">{children}</div>;
}


/** Menu-style list of the same entry points, for the glass menu inside the immersive world. */
export function JarvisMenuButtons({ onPick }: { onPick?: () => void }) {
  return (
    <div role="group" aria-label="Jarvis panels" className="space-y-1">
      {buttons.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" onClick={() => { openJarvisPanel(id); onPick?.(); }} aria-haspopup="dialog"
          className="flex w-full items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-left hover:bg-white/20">
          <Icon size={14} aria-hidden="true" />{label}
        </button>
      ))}
    </div>
  );
}

/** `buttons={false}` keeps only the bubbles (the immersive map opens them from its own menu). */
export function JarvisDock({ buttons: showButtons = true }: { buttons?: boolean } = {}) {
  const [open, setOpen] = useState<JarvisPanelId | null>(null);
  const close = () => setOpen(null);
  useEffect(() => {
    const on = (event: Event) => setOpen((event as CustomEvent<JarvisPanelId>).detail);
    window.addEventListener(OPEN_EVENT, on);
    const waiting = dockListening(true);
    if (waiting) setOpen(waiting);
    return () => { window.removeEventListener(OPEN_EVENT, on); dockListening(false); };
  }, []);
  return (
    <>
      {showButtons && <nav aria-label="Jarvis panels" className="flex flex-wrap gap-2">
        {buttons.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => setOpen(id)} aria-haspopup="dialog"
            className="flex items-center gap-2 rounded-full border border-white/35 bg-white/15 px-4 py-1.5 text-sm font-semibold text-white shadow-lg backdrop-blur-xl hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-[#ffd76a]">
            <Icon size={15} aria-hidden="true" />{label}
          </button>
        ))}
      </nav>}
      {open === 'missions' && <JarvisGlassPanel title="Missions" onClose={close} wide><PagePanel><MissionsPanel /></PagePanel></JarvisGlassPanel>}
      {open === 'intelligence' && <JarvisGlassPanel title="Intelligence" onClose={close} wide><PagePanel><div className="p-4"><RudyIntelligence /></div></PagePanel></JarvisGlassPanel>}
      {open === 'chat' && (
        <JarvisGlassPanel title="Jarvis chat" onClose={close} wide>
          <div className="h-[70vh]"><ChatArea /></div>
        </JarvisGlassPanel>
      )}
      {open === 'connectors' && <JarvisGlassPanel title="Connectors" onClose={close}><ConnectorsPanel /></JarvisGlassPanel>}
      {open === 'status' && <JarvisGlassPanel title="Status" onClose={close}><StatusPanel /></JarvisGlassPanel>}
      {open === 'memory' && <JarvisGlassPanel title="Memory" onClose={close}><MemoryPanel /></JarvisGlassPanel>}
      {open === 'settings' && <JarvisGlassPanel title="Settings" onClose={close} wide><PagePanel><SettingsPage /></PagePanel></JarvisGlassPanel>}
      {open === 'agents' && <JarvisGlassPanel title="Agents" onClose={close} wide><PagePanel><AgentsPage /></PagePanel></JarvisGlassPanel>}
      {open === 'logs' && <JarvisGlassPanel title="Logs" onClose={close} wide><PagePanel><LogsPage /></PagePanel></JarvisGlassPanel>}
      {open === 'datasources' && <JarvisGlassPanel title="Data Sources" onClose={close} wide><PagePanel><DataSourcesPage /></PagePanel></JarvisGlassPanel>}
      {open === 'dashboard' && <JarvisGlassPanel title="Dashboard" onClose={close} wide><PagePanel><DashboardPage /></PagePanel></JarvisGlassPanel>}
    </>
  );
}
