import { useEffect, useRef, useState, type FormEvent } from 'react';
import { approveRudyOrder, askRudyModel, awaitJarvisGeneral, generalUsesJarvis, sendJarvisGeneral, sendRudyOrder, type JarvisGeneralReply, type RudyMission, type RudyOrder, type RudyReply } from '../../lib/rudy-feed';
import { departmentLabel } from './floor-layout';
import { askRudy, askSuggestions, type RudyAnswer } from './ask-rudy';
import { statusColor } from './world-layout';
import { ReplyBubbles, type Say } from './RudyReplyBubbles';

// The Ask RUDY widget (D-031): a small bot in the corner of the Command view. Answers come from the
// live mission feed; every mission it names is a button that opens that mission.

type Turn = { id: number; q: string; a: RudyAnswer; order?: RudyOrder; jarvis?: JarvisGeneralReply; reply?: RudyReply; thinking?: boolean; working?: boolean; error?: string; started?: number; approving?: boolean };

/** Plain words for where an answer came from (local first, then free cloud, then paid). */
const ROUTE_LABEL: Record<string, string> = { 'local-small': 'local · small', local: 'local', 'free-cloud': 'free cloud', paid: 'paid', none: 'no tier' };
export const routeTag = (r: RudyReply) => `${ROUTE_LABEL[r.route] ?? r.route}${r.model ? ` · ${r.model}` : ''}${r.usd ? ` · $${r.usd.toFixed(4)}` : ''} · ${r.seconds}s`;

/** An order (not a question about missions) goes to RUDY's teams: no mission matched and it reads like a task. */
const ORDER_VERBS = /^(please\s+)?(make|build|create|add|research|find|fix|review|send|expand|design|improve|update|change|remove|get|set|write|plan|prepare|draft|organize|organise|clean|test|ship|start|run|look into|figure out|give|put|move|turn)\b/i;
export const isOrder = (q: string, a: RudyAnswer) => {
  const t = q.trim();
  if (t.endsWith('?') || t.split(/\s+/).length < 3) return false;
  return ORDER_VERBS.test(t) || !a.matches.length;
};

/** RUDY as a small character: round helmet, visor eyes, antenna light (user: "a widget guy that looks like an assistant"). */
function BotIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <line x1="24" y1="4" x2="24" y2="10" stroke="#cfe9ff" strokeWidth="2" strokeLinecap="round" />
      <circle cx="24" cy="4" r="2.6" fill="#ffcc4d" />
      <rect x="7" y="10" width="34" height="30" rx="14" fill="#eaf4ff" stroke="#9fc7ef" strokeWidth="1.5" />
      <rect x="12" y="17" width="24" height="13" rx="6.5" fill="#12304d" />
      <circle cx="19" cy="23.5" r="2.6" fill="#5ee7ff" />
      <circle cx="29" cy="23.5" r="2.6" fill="#5ee7ff" />
      <path d="M19 34q5 3 10 0" fill="none" stroke="#7aa6cf" strokeWidth="2" strokeLinecap="round" />
      <rect x="3" y="21" width="5" height="9" rx="2.5" fill="#cfe2f7" />
      <rect x="40" y="21" width="5" height="9" rx="2.5" fill="#cfe2f7" />
    </svg>
  );
}

/** What RUDY says for a turn (the text that becomes bubbles). */
function replyText(turn: Turn): string {
  return turn.thinking ? 'Thinking… (trying my local models first)'
    : turn.reply ? turn.reply.text
    : turn.working ? 'On it — briefing my officers…'
    : turn.error ? `I couldn't reach my teams: ${turn.error}`
    : turn.jarvis ? jarvisReplyText(turn.jarvis)
    : turn.order ? `Got it. ${turn.order.lead_rank ?? 'Lead'} ${turn.order.lead_name ?? turn.order.lead} owns this (${turn.order.id}). I split it into ${turn.order.aspects.length} parts: ${turn.order.aspects.map((x) => `${x.title} → ${x.owner}`).join('; ')}. Research starts with your TikTok saves, then peer review; nothing ships until it passes the review gate.`
    : turn.a.answer;
}

/** The Jarvis route's reply (setting `general.useJarvis`): the answer, or where to approve it. */
export function jarvisReplyText(j: JarvisGeneralReply): string {
  if (j.gate === 'pending') return `That sends something outward, so it waits for you. Approve it in the approval bell (mission ${j.id}) and I will run it.`;
  if (j.gate === 'denied') return `Understood, I did not run it (mission ${j.id}).`;
  return `${j.answer?.trim() || 'Done.'} (mission ${j.id})`;
}

let turnCounter = 0;

export function RudyAskWidget({ missions, onOpen, onOpenChange, openSignal = 0, onSay }: { missions: RudyMission[]; onOpen: (id: string) => void; onOpenChange?: (open: boolean) => void;
  /** Bump to open the chat from outside (clicking the General on the map). */ openSignal?: number; /** Latest reply bubbles, mirrored above the General in the world. */ onSay?: (s: Say) => void; }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (openSignal > 0) setOpen(true); }, [openSignal]);
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [turns]);

  function ask(q: string) {
    if (!q.trim()) return;
    const a = askRudy(q, missions);
    const order = isOrder(q, a);
    const general = !order && !a.matches.length; // not about a mission: a real question for the model ladder
    const id = ++turnCounter;
    const history = turns.flatMap((x) => [{ role: 'user', text: x.q }, { role: 'assistant', text: x.reply?.text ?? x.a.answer }]);
    setTurns((t) => [...t.slice(-5), { id, q: q.trim(), a, working: order, thinking: general }]);
    setText('');
    if (general) {
      askRudyModel(q.trim(), history)
        .then((r) => setTurns((t) => t.map((x) => (x.id === id ? { ...x, thinking: false, reply: r } : x))))
        .catch((e: Error) => setTurns((t) => t.map((x) => (x.id === id ? { ...x, thinking: false, error: e.message } : x))));
      return;
    }
    if (!order) return;
    if (generalUsesJarvis()) {
      const key = q.trim();
      const settle = (j: JarvisGeneralReply) => setTurns((t) => t.map((x) => (x.q === key && (x.working || x.jarvis?.id === j.id) ? { ...x, working: false, jarvis: j } : x)));
      sendJarvisGeneral(key)
        .then((j) => {
          settle(j);
          if (j.gate === 'pending') awaitJarvisGeneral(j.id).then(settle).catch((e: Error) => setTurns((t) => t.map((x) => (x.jarvis?.id === j.id ? { ...x, error: e.message } : x))));
        })
        .catch((e: Error) => setTurns((t) => t.map((x) => (x.q === key && x.working ? { ...x, working: false, error: e.message } : x))));
      return;
    }
    sendRudyOrder(q.trim())
      .then((o) => setTurns((t) => t.map((x) => (x.q === q.trim() && x.working ? { ...x, working: false, order: o } : x))))
      .catch((e: Error) => setTurns((t) => t.map((x) => (x.q === q.trim() && x.working ? { ...x, working: false, error: e.message } : x))));
  }
  function approve(id: string) {
    setTurns((t) => t.map((x) => (x.order?.id === id ? { ...x, approving: true } : x)));
    approveRudyOrder(id)
      .then((r) => setTurns((t) => t.map((x) => (x.order?.id === id ? { ...x, approving: false, started: r.missions.length } : x))))
      .catch((e: Error) => setTurns((t) => t.map((x) => (x.order?.id === id ? { ...x, approving: false, error: e.message } : x))));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    ask(text);
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} aria-label="Ask RUDY"
        className="pointer-events-auto absolute bottom-4 right-4 flex items-center gap-2 rounded-full border border-white/40 bg-white/20 py-1.5 pl-1.5 pr-4 text-sm font-semibold text-white shadow-[0_8px_30px_rgba(0,0,0,0.25)] backdrop-blur-xl hover:bg-white/30">
        <span className="rudy-bob grid size-11 place-items-center rounded-full bg-white/80 shadow-inner"><BotIcon size={38} /></span>
        <span className="rounded-2xl rounded-bl-sm bg-white/90 px-3 py-1 text-[#0b1726]">Ask RUDY</span>
      </button>
    );
  }
  return (
    <section aria-label="Ask RUDY" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }}
      className="pointer-events-auto absolute bottom-4 right-4 flex max-h-[30rem] w-[22rem] flex-col rounded-[28px] border border-white/35 bg-white/15 text-sm text-white shadow-[0_20px_60px_rgba(0,0,0,0.35)] backdrop-blur-2xl">
      <header className="flex items-center justify-between px-4 pb-2 pt-3">
        <span className="flex items-center gap-2 font-semibold"><span className="grid size-9 place-items-center rounded-full bg-white/85"><BotIcon size={30} /></span> RUDY <span className="text-xs font-normal text-white/70">· your command assistant</span></span>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close Ask RUDY" className="rounded-full bg-white/15 px-2.5 py-1 hover:bg-white/30">✕</button>
      </header>
      <div ref={log} tabIndex={0} aria-label="Conversation with RUDY" className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-white/70" aria-live="polite">
        {!turns.length && <div className="flex items-end gap-2"><BotIcon size={26} /><p className="rounded-2xl rounded-bl-sm bg-white/90 px-3 py-2 text-[#0b1726]">Hi! I read the live mission feed. Ask me what is stuck, what finished, or about a division.</p></div>}
        {turns.map((turn, i) => (
          <div key={i} className="space-y-1.5">
            <p className="ml-10 rounded-2xl rounded-br-sm bg-[#0a84ff] px-3 py-2 text-right text-white">{turn.q}</p>
            <ReplyBubbles id={`${turn.id}-main`} text={replyText(turn)} icon={<BotIcon size={26} />} onSay={i === turns.length - 1 ? onSay : undefined} />
            {turn.reply && <p className="ml-8 text-[10px] text-white/70" title={turn.reply.trail.map((s) => `${s.tier}: ${s.why}`).join(' → ')}>{routeTag(turn.reply)}</p>}
            {turn.order && turn.order.gate === 'pending' && turn.started === undefined && (
              <button type="button" disabled={turn.approving} onClick={() => approve(turn.order!.id)}
                className="ml-8 rounded-full bg-[#34c759] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[#2fb350] disabled:opacity-60">
                {turn.approving ? 'Starting…' : 'Approve plan'}
              </button>)}
            {turn.started !== undefined && <ReplyBubbles id={`${turn.id}-go`} icon={<BotIcon size={26} />} onSay={i === turns.length - 1 ? onSay : undefined}
              text={`Approved. ${turn.started} missions started — watch the soldiers head out on the map. Results land in Obsidian under Agents/Pipeline/${turn.order?.id}.`} />}
            {turn.a.matches.length > 0 && !turn.order && !turn.jarvis && !turn.working && !turn.error && <ul className="space-y-1">
              {turn.a.matches.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => onOpen(m.id)}
                    className="ml-8 flex w-[calc(100%-2rem)] items-center justify-between gap-2 rounded-xl bg-white/15 px-3 py-1.5 text-left text-xs hover:bg-white/25">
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
          <button key={s} type="button" onClick={() => ask(s)} className="rounded-full bg-white/15 px-2.5 py-1 text-xs text-white hover:bg-white/30">{s}</button>
        ))}
      </div>
      <form onSubmit={submit} className="flex gap-2 p-3 pt-1">
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Message RUDY…" aria-label="Question for RUDY"
          className="min-w-0 flex-1 rounded-full border border-white/40 bg-white/85 px-4 py-2 text-[#0b1726] outline-none placeholder:text-[#4d6a85] focus:ring-2 focus:ring-[#0a84ff]" />
        <button type="submit" className="rounded-full bg-[#0a84ff] px-4 py-2 font-semibold text-white">Ask</button>
      </form>
    </section>
  );
}
