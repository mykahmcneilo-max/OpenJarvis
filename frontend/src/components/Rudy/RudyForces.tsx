import { useMemo } from 'react';
import { useRudyFeed } from '../../lib/rudy-feed';
import { buildForces, readingAge, type ForceTeam } from './forces';

// FORCES drawer (D-031): every model and tool at work, the units it powers and its real usage.

function Meter({ label, pct }: { label: string; pct: number | null }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 shrink-0 text-[10px] text-[#7fd8ff]">{label}</span>
      {pct === null ? <span className="text-[10px] text-[#4d6a85]">unreported</span> : <>
        <div className="h-1.5 flex-1 rounded bg-[#163050]" role="meter" aria-label={`${label} used`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-1.5 rounded ${pct >= 97 ? 'bg-[#ff4d5e]' : pct >= 85 ? 'bg-[#ffb347]' : 'bg-[#38e1ff]'}`} style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
        <span className="w-9 text-right text-[10px]">{Math.round(pct)}%</span>
      </>}
    </div>
  );
}

type FreeCloud = { calls: number; ok: number; tokens: number; by_provider: Record<string, { calls: number; ok: number }>; last_call_at: number | null };
type Paid = { usd: number; calls: number; cap_usd: number };

export function RudyForces({ onClose }: { onClose: () => void }) {
  const report = useRudyFeed<{ teams: ForceTeam[]; codex_off?: boolean; usage?: { free_cloud_24h?: FreeCloud | null; paid_today?: Paid | null } }>('report', 15000);
  const free = report.data?.usage?.free_cloud_24h;
  const paid = report.data?.usage?.paid_today;
  const forces = useMemo(() => buildForces(report.data?.teams ?? []), [report.data]);
  const codexOff = report.data?.codex_off === true;
  return (
    <section aria-label="Allied forces: models and tools" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
      className="pointer-events-auto absolute bottom-14 left-3 flex max-h-[70%] w-80 flex-col rounded-xl border border-[#38e1ff]/60 bg-[#081426]/90 font-mono text-xs text-[#d8f3ff] shadow-[0_0_24px_rgba(56,225,255,0.25)] backdrop-blur-md">
      <header className="flex items-center justify-between border-b border-[#38e1ff]/25 px-3 py-2">
        <span className="tracking-[0.2em] text-[#38e1ff]">[ ALLIED FORCES ]</span>
        <button type="button" onClick={onClose} aria-label="Close forces" className="rounded px-1.5 text-[#7fd8ff] hover:bg-[#12304d]">✕</button>
      </header>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {!report.data && <p className="text-[#7fd8ff]">{report.unavailable ? 'Report unavailable.' : 'Loading forces…'}</p>}
        {report.unavailable && report.data && <p className="text-[#ffb347]">Offline: showing the last report.</p>}
        {report.data && <article className="rounded-lg border border-[#38e1ff]/20 p-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">Free cloud</h3>
            <span className="text-[10px] text-[#7fd8ff]">FreeLLMAPI gateway · $0</span>
          </div>
          {free ? <>
            <p className="mt-1">{free.ok}/{free.calls} calls answered · {free.tokens.toLocaleString()} tokens · last 24 h</p>
            <p className="mt-1 text-[#9cc7e0]">{Object.entries(free.by_provider).sort((a, b) => b[1].calls - a[1].calls).map(([p, v]) => `${p} ${v.calls}`).join(' · ') || 'no calls yet'}</p>
            <p className="text-[10px] text-[#7fd8ff]">{free.last_call_at ? `last call ${readingAge(free.last_call_at).text.replace(/^as of |^stale · measured /, '')}` : 'no calls in 24 h'}</p>
          </> : <p className="mt-1 text-[#4d6a85]">unreported (gateway log unavailable)</p>}
        </article>}
        {report.data && <article className="rounded-lg border border-[#38e1ff]/20 p-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">Paid (OpenRouter)</h3>
            <span className="text-[10px] text-[#7fd8ff]">{paid ? `cap $${paid.cap_usd.toFixed(2)}/day` : 'capped'}</span>
          </div>
          {paid ? <p className="mt-1">${paid.usd.toFixed(4)} today · {paid.calls} calls{paid.cap_usd === 0 ? ' · off by your choice' : ''}</p>
            : <p className="mt-1 text-[#4d6a85]">unreported</p>}
        </article>}
        {forces.map((f) => (
          <article key={f.id} className={`rounded-lg border border-[#38e1ff]/20 p-2 ${f.id === 'codex' && codexOff ? 'opacity-50' : ''}`}>
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">{f.label}</h3>
              <span className="text-[10px] text-[#7fd8ff]">{f.id === 'codex' && codexOff ? 'off · turned off by you' : f.engine}</span>
            </div>
            {(f.id === 'claude' || (f.id === 'codex' && !codexOff)) && (() => {
              const age = readingAge(f.checkedAt);
              return <div className={`mt-1 space-y-0.5 ${age.stale ? 'opacity-60' : ''}`}>
                <Meter label="5 h" pct={f.fiveHour} /><Meter label="week" pct={f.weekly} />
                <p className={`text-[10px] ${age.stale ? 'text-[#ffb347]' : 'text-[#7fd8ff]'}`}>
                  {age.text}{f.weekly !== null && f.weekly >= 97 && f.weeklyResetsAt ? ` · back ${new Date(f.weeklyResetsAt * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}
                </p>
              </div>;
            })()}
            {f.tokens !== null && <p className="mt-1">{f.tokens.toLocaleString()} local tokens · {f.premiumCalls ?? 0} premium calls</p>}
            <p className="mt-1 text-[#9cc7e0]">{f.units.length} unit{f.units.length === 1 ? '' : 's'}: {f.units.map((u) => u.name).join(', ')}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
