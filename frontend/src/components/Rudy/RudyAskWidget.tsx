import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { RudyMission } from '../../lib/rudy-feed';
import { departmentLabel } from './floor-layout';
import { askRudy, askSuggestions, type RudyAnswer } from './ask-rudy';
import { statusColor } from './world-layout';

// The Ask RUDY widget (D-031): a small bot in the corner of the Command view. Answers come from the
// live mission feed; every mission it names is a button that opens that mission.

type Turn = { q: string; a: RudyAnswer };

function BotIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2 20.5 7v10L12 22 3.5 17V7z" fill="#0b2238" stroke="#38e1ff" strokeWidth="1.5" />
      <circle cx="9" cy="11" r="1.6" fill="#38e1ff" />
      <circle cx="15" cy="11" r="1.6" fill="#38e1ff" />
      <path d="M8.5 15.2q3.5 2 7 0" fill="none" stroke="#38e1ff" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export function RudyAskWidget({ missions, onOpen, onOpenChange }: { missions: RudyMission[]; onOpen: (id: string) => void; onOpenChange?: (open: boolean) => void; }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [turns]);

  function ask(q: string) {
    if (!q.trim()) return;
    setTurns((t) => [...t.slice(-5), { q: q.trim(), a: askRudy(q, missions) }]);
    setText('');
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    ask(text);
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} aria-label="Ask RUDY"
        className="pointer-events-auto absolute bottom-3 right-3 flex items-center gap-2 rounded-full border border-[#38e1ff]/60 bg-[#081426]/85 py-1.5 pl-1.5 pr-3 font-mono text-[11px] tracking-widest text-[#bfefff] shadow-[0_0_18px_rgba(56,225,255,0.35)] backdrop-blur-md hover:bg-[#0f2a45]">
        <BotIcon /> ASK RUDY
      </button>
    );
  }
  return (
    <section aria-label="Ask RUDY" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }}
      className="pointer-events-auto absolute bottom-3 right-3 flex max-h-[24rem] w-80 flex-col rounded-xl border border-[#38e1ff]/60 bg-[#081426]/90 font-mono text-xs text-[#d8f3ff] shadow-[0_0_28px_rgba(56,225,255,0.3)] backdrop-blur-md">
      <header className="flex items-center justify-between border-b border-[#38e1ff]/25 px-3 py-2">
        <span className="flex items-center gap-2 tracking-[0.2em] text-[#38e1ff]"><BotIcon size={18} /> [ ASK RUDY ]</span>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close Ask RUDY" className="rounded px-1.5 text-[#7fd8ff] hover:bg-[#12304d]">✕</button>
      </header>
      <div ref={log} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-2" aria-live="polite">
        {!turns.length && <p className="text-[#7fd8ff]">I read the live mission feed. Ask what is stuck, what finished, or about a department.</p>}
        {turns.map((turn, i) => (
          <div key={i} className="space-y-1.5">
            <p className="ml-8 rounded-lg bg-[#12304d] px-2 py-1 text-right">{turn.q}</p>
            <p className="mr-4 rounded-lg border border-[#38e1ff]/25 px-2 py-1">{turn.a.answer}</p>
            {turn.a.matches.length > 0 && <ul className="space-y-1">
              {turn.a.matches.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => onOpen(m.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-md border border-[#38e1ff]/20 px-2 py-1 text-left hover:border-[#38e1ff]/70 hover:bg-[#0f2a45]">
                    <span className="truncate">{m.playbook}{m.playbook.startsWith('fixture.') ? ' · demo' : ''}</span>
                    <span className="shrink-0 text-[10px]" style={{ color: statusColor(m.status) }}>{m.status} · {departmentLabel(m.department || 'hq')}</span>
                  </button>
                </li>
              ))}
            </ul>}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-1 px-3 pb-2">
        {askSuggestions.map((s) => (
          <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-[#38e1ff]/30 px-2 py-0.5 text-[10px] text-[#7fd8ff] hover:bg-[#12304d]">{s}</button>
        ))}
      </div>
      <form onSubmit={submit} className="flex gap-1 border-t border-[#38e1ff]/25 p-2">
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about missions…" aria-label="Question for RUDY"
          className="min-w-0 flex-1 rounded-md border border-[#38e1ff]/30 bg-[#06101c] px-2 py-1 text-[#d8f3ff] outline-none placeholder:text-[#4d6a85] focus:border-[#38e1ff]" />
        <button type="submit" className="rounded-md bg-[#38e1ff] px-2 py-1 font-semibold text-[#06121f]">Ask</button>
      </form>
    </section>
  );
}
