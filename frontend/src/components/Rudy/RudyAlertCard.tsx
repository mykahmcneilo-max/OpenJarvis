import { useEffect, useMemo, useState } from 'react';
import { useRudyFeed, type RudyDiagnosis, type RudyMission, type RudyMissionDetail } from '../../lib/rudy-feed';
import { departmentLabel } from './floor-layout';

// Visual alert (D-031): when missions are blocked, a glass card shows the incident with a small
// "when they got stuck" graph, a step-by-step replay of the mission's events, and Why stuck?.
// Fixtures are labelled DEMO.

const BUCKETS = 12;
const BUCKET_HOURS = 2;

/** How many of the blocked missions last changed in each 2-hour slot of the past day (oldest first). */
export function stuckHistogram(blocked: RudyMission[], now: number) {
  const counts = Array.from({ length: BUCKETS }, () => 0);
  for (const m of blocked) {
    if (typeof m.updated !== 'number') continue;
    const age = Math.floor((now - m.updated) / (BUCKET_HOURS * 3600));
    counts[BUCKETS - 1 - Math.min(BUCKETS - 1, Math.max(0, age))] += 1;
  }
  return counts;
}

export const isFixture = (m: RudyMission) => m.playbook.startsWith('fixture.');

function Replay({ id, reduced }: { id: string; reduced: boolean }) {
  const detail = useRudyFeed<RudyMissionDetail>(`missions/${encodeURIComponent(id)}`, null);
  const events = detail.data?.events ?? [];
  const [at, setAt] = useState(reduced ? Number.MAX_SAFE_INTEGER : 0);
  useEffect(() => {
    if (reduced || !events.length) return;
    setAt(0);
    const timer = window.setInterval(() => setAt((i) => (i + 1 >= events.length ? i : i + 1)), 700);
    return () => window.clearInterval(timer);
  }, [events.length, reduced]);
  if (detail.unavailable && !detail.data) return <p className="text-[#ff8a95]">Replay unavailable: the mission feed is currently offline. Please check your connection and try again later.</p>;
  if (!detail.data) return <p className="text-[#7fd8ff]">Loading the mission's events…</p>;
  if (!events.length) return <p className="text-[#7fd8ff]">No events recorded for this mission. <span title="View mission events"></span></p>;
  return (
    <ol aria-label="Mission replay" className="max-h-32 space-y-0.5 overflow-y-auto">
      {events.map((e, i) => (
        <li key={e.id} className={`flex gap-2 rounded px-1 transition-opacity ${i <= at ? 'opacity-100' : 'opacity-25'} ${i === Math.min(at, events.length - 1) ? 'bg-[#12304d]' : ''}`}>
          <span className="w-5 shrink-0 text-right text-[#4d8ab3]">{i + 1}</span>
          <span className="shrink-0 text-[#38e1ff]">{e.kind}</span>
          <span className="truncate text-[#9cc7e0]">{Object.entries(e.detail).slice(0, 2).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(' · ')}</span>
        </li>
      ))}
    </ol>
  );
}

function Why({ id }: { id: string }) {
  const d = useRudyFeed<RudyDiagnosis>(`diagnose/${encodeURIComponent(id)}`, null);
  if (d.unavailable && !d.data) return <p className="text-[#ff8a95]">Diagnosis unavailable right now.</p>;
  if (!d.data) return <p className="text-[#7fd8ff]">Diagnosing…</p>;
  return (
    <div className="space-y-0.5">
      {d.data.failed_step && <p>Failed step: <span className="text-[#ffb347]">{d.data.failed_step}</span></p>}
      <p>Blocker: {d.data.blocker.replace(/^blocker:\s*/i, '')}</p>
      <p className="text-[#4be08a]">Next: {d.data.next}</p>
    </div>
  );
}

export function RudyAlertCard({ missions, selectedId, onOpen, reduced }: {
  missions: RudyMission[]; selectedId: string | null; onOpen: (id: string) => void; reduced: boolean;
}) {
  const blocked = useMemo(() => missions.filter((m) => m.status === 'blocked').sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0)), [missions]);
  const [index, setIndex] = useState(0);
  const [panel, setPanel] = useState<'none' | 'replay' | 'why'>('none');
  const [expanded, setExpanded] = useState(false);
  const now = useMemo(() => Date.now() / 1000, [missions]);
  const bars = useMemo(() => stuckHistogram(blocked, now), [blocked, now]);
  if (!blocked.length) {
    return <div className="pointer-events-none absolute left-3 top-11 rounded-full border border-[#4be08a]/50 bg-[#081426]/75 px-3 py-1 font-mono text-[11px] tracking-widest text-[#4be08a] backdrop-blur">ALL CLEAR · no incidents</div>;
  }
  const chosen = blocked.find((m) => m.id === selectedId);
  const m = chosen ?? blocked[Math.min(index, blocked.length - 1)];
  const peak = Math.max(1, ...bars);
  const step = (d: number) => { setIndex((i) => (i + d + blocked.length) % blocked.length); setPanel('none'); };
  if (!expanded && !chosen) {
    return (
      <button type="button" onClick={() => setExpanded(true)} aria-expanded={false}
        aria-label={`${blocked.length} incidents. Newest: ${m.playbook}. Show incident details`}
        className="pointer-events-auto absolute left-3 top-14 flex max-w-[24rem] items-center gap-2 rounded-full border border-[#ff4d5e]/80 bg-[#3a0d14]/45 px-4 py-1.5 text-sm text-white shadow-lg backdrop-blur-xl hover:bg-[#3a0d14]/65">
        <span className="size-2 shrink-0 rounded-full bg-[#ff4d5e]" aria-hidden="true" />
        <span className="font-semibold text-[#ffd0d5]">{blocked.length} incidents</span>
        <span className="truncate">{m.playbook}</span>
        <span aria-hidden="true">▾</span>
      </button>
    );
  }
  return (
    <section aria-label="Incident alert" className="pointer-events-auto absolute left-3 top-11 w-[22rem] rounded-xl border border-[#ff4d5e]/70 bg-[#1a0a12]/80 p-3 font-mono text-xs text-[#ffe3e6] shadow-[0_0_26px_rgba(255,77,94,0.35)] backdrop-blur-md">
      <header className="mb-1 flex items-center justify-between gap-2">
        <span className="tracking-[0.2em] text-[#ff8a95]">[ INCIDENT {blocked.indexOf(m) + 1}/{blocked.length} ]</span>
        <span className="flex items-center gap-1">
          {isFixture(m) && <span className="rounded bg-[#ffb347] px-1.5 text-[10px] font-bold text-[#1a0a12]">DEMO</span>}
          <button type="button" aria-label="Previous incident" onClick={() => step(-1)} className="rounded px-1 hover:bg-[#3a1520]">‹</button>
          <button type="button" aria-label="Next incident" onClick={() => step(1)} className="rounded px-1 hover:bg-[#3a1520]">›</button>
          <button type="button" aria-label="Collapse incident card" onClick={() => setExpanded(false)} className="rounded px-1 hover:bg-[#3a1520]">▴</button>
        </span>
      </header>
      <p className="truncate text-sm font-semibold">{m.playbook}</p>
      <p className="text-[#ffb3ba]">{departmentLabel(m.department || 'hq')} · {m.worker ?? 'unassigned'} · step {Math.min(m.step + 1, Math.max(m.total_steps, 1))} of {Math.max(m.total_steps, 1)}</p>
      <div className="mt-2 flex items-end gap-0.5" role="img" aria-label={`When the ${blocked.length} blocked missions last changed, past 24 hours in 2-hour slots: ${bars.join(', ')}`}>
        {bars.map((n, i) => <span key={i} className="w-full rounded-sm bg-[#ff4d5e]" style={{ height: `${4 + (n / peak) * 22}px`, opacity: n ? 0.9 : 0.18 }} />)}
      </div>
      <p className="mt-0.5 flex justify-between text-[10px] text-[#b3707a]"><span>24 h ago</span><span>got stuck</span><span>now</span></p>
      <div className="mt-2 flex flex-wrap gap-1">
        <button type="button" onClick={() => setPanel(panel === 'replay' ? 'none' : 'replay')} aria-pressed={panel === 'replay'}
          className="rounded-md border border-[#ff8a95]/60 px-2 py-0.5 hover:bg-[#3a1520]">Replay</button>
        <button type="button" onClick={() => setPanel(panel === 'why' ? 'none' : 'why')} aria-pressed={panel === 'why'}
          className="rounded-md border border-[#ff8a95]/60 px-2 py-0.5 hover:bg-[#3a1520]">Why stuck?</button>
        <button type="button" onClick={() => onOpen(m.id)} className="rounded-md bg-[#ff4d5e] px-2 py-0.5 font-semibold text-[#1a0a12]">Open mission</button>
      </div>
      {panel !== 'none' && <div className="mt-2 border-t border-[#ff4d5e]/30 pt-2">
        {panel === 'replay' ? <Replay key={m.id} id={m.id} reduced={reduced} /> : <Why key={m.id} id={m.id} />}
      </div>}
    </section>
  );
}
