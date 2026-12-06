import { useEffect, useMemo, useRef, useState } from 'react';
import { capabilitiesFor, capabilitiesForDivision, type CapTeam } from '../../lib/capabilities';
import { currentStepText, divisionProgress, plainPlaybook, type ProgressGroup, type ProgressMission } from '../../lib/progress';
import { missionControls } from '../../lib/progress-controls';
import { runMissionAction, useRudyFeed, type RudyMission } from '../../lib/rudy-feed';
import { departmentLabel } from './floor-layout';

/** Troubleshooting (retry, cancel, stuck lists) stays wired but hidden from the user. */
const SHOW_TROUBLESHOOTING = false;

const R = 20;
const C = 2 * Math.PI * R;
const btn = 'rounded-xl bg-white/10 px-2.5 py-1 text-xs hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-[#38e1ff] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-white/10';

export function ProgressRing({ percent, label }: { percent: number; label: string }) {
  return (
    <svg viewBox="0 0 48 48" className="size-12 shrink-0" role="img" aria-label={`${label}: ${percent} percent done`}>
      <circle cx="24" cy="24" r={R} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="5" />
      <circle cx="24" cy="24" r={R} fill="none" stroke="#4cd0a0" strokeWidth="5" strokeLinecap="round"
        strokeDasharray={`${(C * percent) / 100} ${C}`} transform="rotate(-90 24 24)" className="transition-[stroke-dasharray] duration-500 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-white/70" />
      <text x="24" y="28" textAnchor="middle" fontSize="12" fontWeight="600" fill="#fff">{percent}%</text>
    </svg>
  );
}

function MissionRow({ m, onOpen, onAct, busy }: { m: ProgressMission; onOpen: (id: string) => void; onAct: (id: string, a: 'cancel' | 'retry') => void; busy: boolean }) {
  return (
    <li className="space-y-1.5 rounded-2xl bg-white/5 p-2">
      <p className="text-xs">{currentStepText(m)}</p>
      <div className="flex flex-wrap gap-1.5">
        {SHOW_TROUBLESHOOTING && missionControls(m.status).map((c) => (
          <button key={c.id} type="button" className={btn} disabled={!c.enabled || busy}
            title={c.note ? `${c.label}: ${c.note}` : `Click to ${c.label}`}
            onClick={() => (c.id === 'cancel' || c.id === 'retry') && onAct(m.id, c.id)}>
            {c.label}{c.note ? ` (${c.note})` : ''}
          </button>
        ))}
        <button type="button" className={btn} onClick={() => onOpen(m.id)}>See details</button>
      </div>
    </li>
  );
}

function Division({ g, caps, onOpen, onAct, busy }: { g: ProgressGroup; caps: ReturnType<typeof capabilitiesFor>; onOpen: (id: string) => void; onAct: (id: string, a: 'cancel' | 'retry') => void; busy: boolean }) {
  const output = g.lastDone ?? g.current;
  return (
    <section aria-label={g.label} className="space-y-2 rounded-2xl border border-white/15 bg-white/5 p-3">
      <div className="flex items-center gap-3">
        <ProgressRing percent={g.percent} label={g.label} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold" title={g.label}>{g.label}</h3>
          <p className="text-xs text-white/75">{g.running} running · {g.done} done · {g.blocked} blocked</p>
        </div>
      </div>
      {g.current && g.current.status !== 'blocked' && <p className="text-xs" aria-live="polite">{currentStepText(g.current)}</p>}
      {output && <button type="button" className={btn} onClick={() => onOpen(output.id)}>See last output: {plainPlaybook(output.playbook)}</button>}
      {SHOW_TROUBLESHOOTING && g.blockedMissions.length > 0 && <ul aria-label={`${g.label} blocked work`} className="space-y-1.5">
        {g.blockedMissions.slice(0, 2).map((m) => <MissionRow key={m.id} m={m} onOpen={onOpen} onAct={onAct} busy={busy} />)}
        {g.blockedMissions.length > 2 && <li className="px-1 text-xs text-white/70">and {g.blockedMissions.length - 2} more stuck missions</li>}
      </ul>}
      {SHOW_TROUBLESHOOTING && g.current && g.current.status !== 'blocked' && g.current.status !== 'done' && <ul aria-label={`${g.label} current work`}>
        <MissionRow m={g.current} onOpen={onOpen} onAct={onAct} busy={busy} />
      </ul>}
      <details className="text-xs">
        <summary className="cursor-pointer rounded-lg px-1 py-0.5 text-white/85 focus-visible:outline-2 focus-visible:outline-[#38e1ff]">What these bots can do ({caps.length})</summary>
        {caps.length ? <ul className="mt-1.5 space-y-1">
          {caps.map((c) => (
            <li key={c.name} className="rounded-xl bg-white/5 px-2 py-1">
              <span className="font-medium">{c.name}</span> · {c.status}
              <br /><span className="text-white/70">Model: {c.model} · {c.tools}</span>
            </li>
          ))}
        </ul> : <p className="mt-1 text-white/70">No bot details reported for this division.</p>}
      </details>
    </section>
  );
}

export function RudyProgress({ missions, onOpenMission, onClose }: { missions: RudyMission[]; onOpenMission: (id: string) => void; onClose: () => void }) {
  const report = useRudyFeed<{ teams: CapTeam[] }>('report', 15000);
  const caps = useMemo(() => capabilitiesFor(report.data?.teams ?? []), [report.data]);
  const groups = useMemo(() => divisionProgress(missions, departmentLabel), [missions]);
  const total = useMemo(() => {
    const live = missions.filter((m) => m.status !== 'cancelled');
    const done = live.filter((m) => m.status === 'done').length;
    return { done, all: live.length, percent: live.length ? Math.round((done / live.length) * 100) : 0 };
  }, [missions]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); }, []);

  async function act(id: string, action: 'cancel' | 'retry') {
    setBusy(true);
    try {
      const ok = await runMissionAction(id, action, undefined, (message) => window.confirm(message));
      if (ok) setNotice(action === 'retry' ? 'Retrying. Progress will update in a moment.' : 'Cancelled.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'That did not work.');
    } finally { setBusy(false); }
  }

  return (
    <aside role="dialog" aria-label="Progress" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
      className="rudy-reveal pointer-events-auto absolute bottom-4 right-3 top-24 z-20 flex w-[26rem] max-w-[calc(100%-1.5rem)] flex-col rounded-3xl border border-white/30 bg-[#0b1726]/60 text-white shadow-2xl backdrop-blur-2xl">
      <header className="flex items-center gap-3 p-4 pb-2">
        <ProgressRing percent={total.percent} label="Everything" />
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Progress</h2>
          <p className="text-xs text-white/75">{total.done} of {total.all} jobs done</p>
        </div>
        <button ref={close} type="button" onClick={onClose} aria-label="Close progress" className={btn}>✕</button>
      </header>
      {notice && <p role="status" className="mx-4 rounded-xl bg-white/10 px-3 py-1.5 text-xs">{notice}</p>}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4 pt-2">
        {groups.length ? groups.map((g) => (
          <Division key={g.id} g={g} caps={capabilitiesForDivision(caps, g.id)} onOpen={onOpenMission} onAct={act} busy={busy} />
        )) : <p className="text-sm text-white/75">No work has started yet.</p>}
        {report.unavailable && <p role="status" className="text-xs text-white/70">Bot details are unavailable right now.</p>}
      </div>
    </aside>
  );
}
