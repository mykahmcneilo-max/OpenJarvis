import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api, streamChat, type Attachment, type Catalog, type FileHit, type Mission, type Mode, type Msg, type Pc, type Phone } from './api';
import { BUILDINGS, building, type BuildingId } from './buildings';
import { agentsFrom, botFor, portrait, WHERE_TAG, type Agent } from './agents';
import type { Focus } from './Island';

// RUDY Command (user, 2026-12-13): one chat box like Claude, on top of the 3D island. Every building is a
// real part of the app. Redesign pass: ☰ menu pop-up, choose-your-AI class cards, bot portraits,
// status pills, quest tracker, Missions / Model HQ / Radio Tower brought back from the old app.

const Island = lazy(() => import('./Island').then((m) => ({ default: m.Island })));

type Chat = { id: string; title: string; messages: Msg[]; updated: number };
const STORE = 'rudy.chats.v1';
const loadChats = (): Chat[] => { try { return JSON.parse(localStorage.getItem(STORE) || '[]') as Chat[]; } catch { return []; } };
const newId = () => Math.random().toString(36).slice(2, 10);
const MODES: { id: Mode; label: string; emoji: string; tip: string }[] = [
  { id: 'auto', label: 'Auto', emoji: '✨', tip: 'RUDY picks the right model' },
  { id: 'chat', label: 'Chat', emoji: '💬', tip: 'Everyday questions' },
  { id: 'code', label: 'Code', emoji: '🛠️', tip: 'Write and fix code' },
  { id: 'research', label: 'Research', emoji: '🔭', tip: 'Think it through, in depth' },
];
const SUGGEST = ['Plan my week around my classes', 'Explain how a GPU runs AI models', 'Write a Python script that renames photos by date', 'Help me study for a biology exam'];
const ACTIVE = new Set(['queued', 'running', 'waiting', 'blocked', 'paused']);
const realMissions = (ms: Mission[]) => ms.filter((m) => !m.playbook.startsWith('fixture.'));
const missionName = (p: string) => p.split('.').slice(-1)[0].replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const ago = (t: number) => {
  const s = Math.max(0, Date.now() / 1000 - t);
  return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
};

export function App() {
  const [chats, setChats] = useState<Chat[]>(loadChats);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<Mode>('auto');
  const [model, setModel] = useState(() => localStorage.getItem('rudy.model') || 'auto');
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [busy, setBusy] = useState<null | 'loading' | 'thinking' | 'writing'>(null);
  const [panel, setPanel] = useState<BuildingId | null>(null);
  const [menu, setMenu] = useState(false);
  const [crewPick, setCrewPick] = useState(false);
  const [showChat, setShowChat] = useState(true);
  const [toast, setToast] = useState('');
  const [pc, setPc] = useState<Pc | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [phone, setPhone] = useState<Phone | null>(null);
  const [focus, setFocus] = useState<Focus>({ at: null, n: 0 });
  const [fontsReady, setFontsReady] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const chat = chats.find((c) => c.id === currentId) ?? null;
  const messages = chat?.messages ?? [];
  const agents = useMemo(() => agentsFrom(catalog), [catalog]);
  const agent = agents.find((a) => a.id === model) ?? agents[0];

  useEffect(() => { localStorage.setItem(STORE, JSON.stringify(chats.slice(0, 200))); }, [chats]);
  useEffect(() => { localStorage.setItem('rudy.model', model); }, [model]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 2600); return () => clearTimeout(t); } }, [toast]);
  // The island labels are drawn into textures once, so wait (briefly) for the game font first.
  useEffect(() => {
    const t = setTimeout(() => setFontsReady(true), 1200);
    document.fonts.load('700 58px Fredoka').finally(() => { clearTimeout(t); setFontsReady(true); });
    return () => clearTimeout(t);
  }, []);
  const refreshPc = useCallback(() => api.pc().then(setPc).catch(() => setPc(null)), []);
  const refreshWorld = useCallback(() => {
    api.missions().then((ms) => setMissions(realMissions(ms))).catch(() => undefined);
    api.phone().then(setPhone).catch(() => setPhone(null));
  }, []);
  useEffect(() => { api.models().then(setCatalog).catch(() => undefined); }, []);
  useEffect(() => {
    refreshPc(); refreshWorld();
    const fast = panel === 'crew' || panel === 'missions' || panel === 'phone';
    const t = setInterval(() => { refreshPc(); refreshWorld(); }, fast ? 4000 : 20000);
    return () => clearInterval(t);
  }, [refreshPc, refreshWorld, panel]);
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight }); }, [messages]);
  useEffect(() => { box.current?.focus(); }, [currentId]);
  // Load the everyday model onto the GPU as soon as the app opens, so the first answer starts fast.
  useEffect(() => { api.warm(model, mode).catch(() => undefined); }, [model, mode]);
  useEffect(() => {
    const k = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { setMenu(false); setCrewPick(false); setPanel(null); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);

  const update = (id: string, fn: (c: Chat) => Chat) => setChats((cs) => cs.map((c) => (c.id === id ? fn(c) : c)));

  async function send(text = input) {
    const q = text.trim();
    if (!q || busy) return;
    let id = currentId;
    const userMsg: Msg = { role: 'user', text: q, file: attachment?.name };
    if (!id) {
      id = newId();
      const c: Chat = { id, title: q.slice(0, 60), messages: [userMsg], updated: Date.now() };
      setChats((cs) => [c, ...cs]); setCurrentId(id);
    } else update(id, (c) => ({ ...c, messages: [...c.messages, userMsg], updated: Date.now() }));
    const history = [...messages, userMsg];
    setInput(''); setShowChat(true); setBusy('loading');
    const ctl = new AbortController(); abort.current = ctl;
    const answer: Msg = { role: 'assistant', text: '' };
    const put = () => update(id!, (c) => {
      const ms = [...c.messages];
      if (ms[ms.length - 1]?.role === 'assistant' && ms.length === history.length + 1) ms[ms.length - 1] = { ...answer };
      else ms.push({ ...answer });
      return { ...c, messages: ms, updated: Date.now() };
    });
    put();
    const sentFile = attachment; setAttachment(null);
    try {
      await streamChat(history, mode, model, sentFile, (e) => {
        if (e.type === 'meta') { answer.model = e.model; answer.where = e.where; answer.why = e.why; put(); }
        else if (e.type === 'thinking') setBusy('thinking');
        else if (e.type === 'token') { answer.text += e.text; setBusy('writing'); put(); }
        else if (e.type === 'done') { answer.secs = e.seconds; answer.tps = e.tps; put(); }
        else if (e.type === 'error') { answer.text += (answer.text ? '\n\n' : '') + `⚠️ ${e.text}`; answer.error = true; put(); }
      }, ctl.signal);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') { answer.text += `\n\n⚠️ Couldn't reach RUDY (${(err as Error).message}). Is the RUDY server running?`; answer.error = true; }
      else answer.text += answer.text ? '\n\n*(stopped)*' : '*(stopped)*';
      put();
    } finally { setBusy(null); abort.current = null; }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); }
  }

  function flyTo(id: BuildingId) {
    const b = building(id);
    setFocus((f) => ({ at: [b.at[0], 0, b.at[1]], n: f.n + 1 }));
  }
  function mapView() { setFocus((f) => ({ at: null, n: f.n + 1 })); setPanel(null); setShowChat(false); setMenu(false); }

  function pick(id: BuildingId) {
    setMenu(false); flyTo(id);
    if (id === 'research' || id === 'build') {
      const m: Mode = id === 'research' ? 'research' : 'code';
      setMode(m); setPanel(null); setToast(m === 'code' ? '🛠️ Workshop: code mode on' : '🔭 Research: deep-thinking mode on');
      box.current?.focus();
      return;
    }
    setPanel((p) => (p === id ? null : id));
  }

  function newChat() { abort.current?.abort(); setCurrentId(null); setPanel(null); setMenu(false); setMode('auto'); setShowChat(true); setFocus((f) => ({ at: null, n: f.n + 1 })); }

  const status = !pc ? { dot: 'red', text: 'RUDY offline' }
    : !pc.ollama ? { dot: 'amber', text: 'Local AI offline' }
      : { dot: 'green', text: 'AI ready' };
  const working = missions.filter((m) => m.status === 'running' || m.status === 'queued').length;
  const waiting = missions.filter((m) => m.status === 'blocked' || m.status === 'waiting' || m.status === 'paused').length;
  const phoneState = !phone ? null : phone.replies_blocked ? 'amber' : phone.ready ? 'green' : 'red';
  // One line per kind of job, so four copies of the same check don't fill the screen.
  const quests = useMemo(() => {
    const seen = new Map<string, { m: Mission; n: number }>();
    for (const m of missions.filter((x) => ACTIVE.has(x.status))) {
      const q = seen.get(m.playbook); if (q) q.n += 1; else seen.set(m.playbook, { m, n: 1 });
    }
    return [...seen.values()].slice(0, 3);
  }, [missions]);
  const drawer = panel ? building(panel) : null;

  return (
    <div className={`app ${panel ? 'has-drawer' : ''}`}>
      {fontsReady ? (
        <Suspense fallback={<div className="island island-fallback" />}>
          <Island active={panel} onPick={pick} focus={focus} />
        </Suspense>
      ) : <div className="island island-fallback" />}

      <header className="topbar">
        <button className={`menu-btn juicy ${menu ? 'on' : ''}`} onClick={() => setMenu((v) => !v)} aria-expanded={menu}>
          <span className="burger">☰</span> MENU
        </button>
        <span className="pill" title="Local AI on your PC"><i className={`dot ${status.dot}`} />{status.text}</span>
        <button className="pill btn hide-sm" onClick={() => pick('missions')} title="Your RUDY bots">
          🤖 {working} working{waiting ? <> · <b className="warn">{waiting} waiting</b></> : null}
        </button>
        {phoneState && <button className="pill btn hide-sm" onClick={() => pick('phone')} title="Texting RUDY from your phone">
          <i className={`dot ${phoneState}`} />📱 {phoneState === 'green' ? 'Phone on' : phoneState === 'amber' ? 'Phone replies off' : 'Phone off'}
        </button>}
        <span className="pill hide-sm" title="No paid AI is used">💰 $0 spent</span>
        <div className="spacer" />
        {messages.length > 0 && <button className="pill btn" onClick={() => setShowChat((v) => !v)}>{showChat ? '🏝️ Island' : '💬 Chat'}</button>}
        <button className="pill btn new" onClick={newChat}>＋ New chat</button>
      </header>

      {menu && (
        <div className="scrim" onClick={() => setMenu(false)}>
          <div className="menu-pop" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Menu">
            <h2>Where to?</h2>
            <div className="tiles">
              {BUILDINGS.map((b) => (
                <button key={b.id} className="tile juicy" style={{ ['--c' as string]: b.color }} onClick={() => pick(b.id)}>
                  <span className="tile-emoji">{b.emoji}</span><b>{b.label}</b><small>{b.hint}</small>
                </button>
              ))}
            </div>
            <div className="menu-row">
              <button className="chunky juicy" style={{ ['--c' as string]: '#0ea5e9' }} onClick={mapView}>🗺️ Map view</button>
              <button className="chunky juicy" style={{ ['--c' as string]: '#22c55e' }} onClick={newChat}>＋ New chat</button>
              <button className="chunky juicy" style={{ ['--c' as string]: '#a855f7' }} onClick={() => { setMenu(false); setCrewPick(true); }}>🎮 Choose your AI</button>
            </div>
          </div>
        </div>
      )}

      {crewPick && <CrewSelect agents={agents} value={agent.id} onClose={() => setCrewPick(false)}
        onPick={(a) => { setModel(a.id); setCrewPick(false); setToast(`${a.name} is on the job`); box.current?.focus(); }} />}

      {quests.length > 0 && !panel && (
        <aside className="quests" aria-label="Active missions">
          <h3>🎯 Missions</h3>
          {quests.map(({ m, n }) => (
            <button key={m.id} className={`quest s-${m.status}`} onClick={() => pick('missions')}>
              <b>{missionName(m.playbook)}{n > 1 ? ` ×${n}` : ''}</b>
              <div className="bar"><i style={{ width: `${m.total_steps ? Math.round((m.step / m.total_steps) * 100) : 10}%` }} /></div>
              <small>{m.status === 'blocked' ? 'Needs a look' : m.status}</small>
            </button>
          ))}
        </aside>
      )}

      {drawer && (
        <aside className="drawer" style={{ ['--accent' as string]: drawer.color }}>
          <div className="drawer-head">
            <h2><span className="badge">{drawer.emoji}</span>{drawer.label}</h2>
            <button className="x juicy" onClick={() => setPanel(null)} aria-label="Close">✕</button>
          </div>
          {panel === 'chat' && <History chats={chats} current={currentId} onOpen={(id) => { setCurrentId(id); setPanel(null); setShowChat(true); }}
            onNew={newChat} onDelete={(id) => { setChats((cs) => cs.filter((c) => c.id !== id)); if (id === currentId) setCurrentId(null); }} />}
          {panel === 'files' && <Files onAttach={(a) => { setAttachment(a); setPanel(null); setToast(`📎 ${a.name} added. Ask anything about it.`); box.current?.focus(); }} />}
          {panel === 'crew' && <Crew pc={pc} agents={agents} value={agent.id} onPick={(a) => { setModel(a.id); setToast(`${a.name} is on the job`); }}
            onToggle={(v) => api.settings({ max_power: v }).then(refreshPc)} />}
          {panel === 'missions' && <Missions missions={missions} onChanged={refreshWorld} onToast={setToast} />}
          {panel === 'phone' && <PhonePanel phone={phone} />}
          {panel === 'settings' && <Settings pc={pc} onChange={(s) => api.settings(s).then(refreshPc)}
            onClear={() => { if (confirm('Delete all saved chats on this PC?')) { setChats([]); setCurrentId(null); } }} />}
        </aside>
      )}

      {messages.length > 0 && showChat && (
        <main className="sheet" ref={scroller}>
          {messages.map((m, i) => <Bubble key={i} m={m} live={busy !== null && i === messages.length - 1} busy={busy} />)}
        </main>
      )}

      <section className={`composer ${messages.length ? '' : 'hero'}`}>
        {!messages.length && <h1 className="greet">What can I help with?</h1>}
        <div className="inputbox">
          {attachment && <div className="chip-file">📎 {attachment.name}<button onClick={() => setAttachment(null)} aria-label="Remove file">✕</button></div>}
          <textarea ref={box} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} rows={1}
            placeholder={mode === 'code' ? 'Describe the code you need…' : mode === 'research' ? 'What should I research?' : `Message ${agent.name}…`}
            style={{ height: Math.min(220, 26 + 22 * Math.max(1, input.split('\n').length)) }} />
          <div className="row">
            <div className="modes">
              {MODES.map((m) => (
                <button key={m.id} title={m.tip} className={`mode ${mode === m.id ? 'on' : ''} m-${m.id}`} onClick={() => setMode(m.id)}>{m.emoji} {m.label}</button>
              ))}
            </div>
            <button className="who juicy" onClick={() => setCrewPick(true)} title="Choose which AI answers">
              <img src={portrait(agent.bot)} alt="" /><span><b>{agent.name}</b><small>{agent.cls}</small></span><i>▾</i>
            </button>
            {busy ? <button className="send stop juicy" onClick={() => abort.current?.abort()} title="Stop">■</button>
              : <button className="send juicy" onClick={() => void send()} disabled={!input.trim()} title="Send (Enter)">➤</button>}
          </div>
        </div>
        {!messages.length && <div className="suggest">{SUGGEST.map((s) => <button key={s} className="juicy" onClick={() => void send(s)}>{s}</button>)}</div>}
      </section>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function Stars({ n }: { n: number }) {
  return <span className="stars">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>;
}

function AgentCard({ a, on, onPick }: { a: Agent; on: boolean; onPick: () => void }) {
  return (
    <button className={`card juicy w-${a.where} ${on ? 'on' : ''}`} onClick={onPick}>
      <div className="card-art"><img src={portrait(a.bot)} alt="" loading="lazy" /></div>
      <div className="card-body">
        <small className="tag">{WHERE_TAG[a.where]}</small>
        <b className="card-name" title={a.name}>{a.name}</b>
        <span className="cls">{a.cls}{a.gb ? ` · ${a.gb} GB` : ''}</span>
        <div className="stat"><span>Speed</span><Stars n={a.speed} /></div>
        <div className="stat"><span>Smarts</span><Stars n={a.smarts} /></div>
        <p>{a.blurb}</p>
      </div>
      {on && <span className="chosen">✓ Chosen</span>}
    </button>
  );
}

function CrewSelect({ agents, value, onPick, onClose }: { agents: Agent[]; value: string; onPick: (a: Agent) => void; onClose: () => void }) {
  return (
    <div className="scrim" onClick={onClose}>
      <div className="select-pop" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Choose your AI">
        <div className="select-head"><h2>Choose your AI</h2><button className="x juicy" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="cards">{agents.map((a) => <AgentCard key={a.id} a={a} on={a.id === value} onPick={() => onPick(a)} />)}</div>
      </div>
    </div>
  );
}

function Bubble({ m, live, busy }: { m: Msg; live: boolean; busy: string | null }) {
  if (m.role === 'user') return <div className="msg user">{m.file && <div className="filetag">📎 {m.file}</div>}{m.text}</div>;
  const bot = botFor(m.where === 'claude' ? 'claude' : m.model);
  return (
    <div className={`msg bot ${m.error ? 'err' : ''}`}>
      <img className="avatar" src={portrait(bot)} alt="" />
      <div className="bot-body">
        {m.model && <div className={`meta w-${m.where ?? 'pc'}`} title={m.why}>{m.model}{m.secs != null && ` · ${m.secs}s`}{m.tps ? ` · ${m.tps} tok/s` : ''}</div>}
        {m.text ? <Markdown text={m.text} /> : live && <div className="typing">{busy === 'thinking' ? 'Thinking it through' : 'Warming up the model'}<span>.</span><span>.</span><span>.</span></div>}
        {!live && m.text && !m.error && <button className="copy" onClick={() => navigator.clipboard.writeText(m.text)}>Copy</button>}
      </div>
    </div>
  );
}

function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
        pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
        a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
      }}>{text}</ReactMarkdown>
    </div>
  );
}

function CodeBlock({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const [done, setDone] = useState(false);
  return (
    <div className="code">
      <button onClick={() => { navigator.clipboard.writeText(ref.current?.innerText ?? ''); setDone(true); setTimeout(() => setDone(false), 1200); }}>{done ? 'Copied ✓' : 'Copy'}</button>
      <pre ref={ref}>{children}</pre>
    </div>
  );
}

function History({ chats, current, onOpen, onNew, onDelete }: { chats: Chat[]; current: string | null; onOpen: (id: string) => void; onNew: () => void; onDelete: (id: string) => void }) {
  return (
    <div className="stack">
      <button className="big juicy" onClick={onNew}>＋ Start a new chat</button>
      {!chats.length && <p className="muted">Your chats will show up here.</p>}
      <ul className="list">
        {chats.map((c) => (
          <li key={c.id} className={c.id === current ? 'on' : ''}>
            <button className="grow" onClick={() => onOpen(c.id)}><b>{c.title}</b><small>{new Date(c.updated).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</small></button>
            <button className="del" onClick={() => onDelete(c.id)} aria-label="Delete chat">🗑</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Files({ onAttach }: { onAttach: (a: Attachment) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<FileHit[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const t = setTimeout(() => { api.files(q).then((r) => { setHits(r.files); setErr(''); }).catch((e) => setErr(String(e.message))); }, 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="stack">
      <input className="search" autoFocus placeholder="Search your Desktop, Documents, Downloads…" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="muted">Pick a text or code file and RUDY reads it into the chat.</p>
      {err && <p className="muted">⚠️ {err}</p>}
      {hits === null && <p className="muted">Looking…</p>}
      {hits?.length === 0 && <p className="muted">No files match.</p>}
      <ul className="list">
        {hits?.map((f) => (
          <li key={f.path}>
            <button className="grow" disabled={!f.readable} title={f.readable ? 'Ask RUDY about this file' : 'RUDY can only read text and code files'}
              onClick={() => api.readFile(f.path).then(onAttach).catch((e) => setErr(String(e.message)))}>
              <b>{f.name}</b><small>{f.folder} · {f.kb} KB{f.readable ? '' : ' · can\'t read this type'}</small>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Meter({ label, used, total, unit, color }: { label: string; used: number; total: number; unit: string; color: string }) {
  const pct = total ? Math.round((used / total) * 100) : 0;
  return (
    <div className="meter">
      <div className="meter-top"><span>{label}</span><b>{used} / {total} {unit}</b></div>
      <div className="bar"><i style={{ width: `${pct}%`, background: color }} /></div>
    </div>
  );
}

function Crew({ pc, agents, value, onPick, onToggle }: { pc: Pc | null; agents: Agent[]; value: string; onPick: (a: Agent) => void; onToggle: (v: boolean) => void }) {
  const loaded = useMemo(() => new Set(pc?.loaded.map((m) => m.name)), [pc]);
  return (
    <div className="stack">
      <p className="muted">Tap a crew member to make them answer your chats. 🟢 means already loaded, so it answers instantly.</p>
      <div className="mini-cards">
        {agents.filter((a) => a.where !== 'cloud' || a.id === 'cloud').map((a) => (
          <button key={a.id} className={`mini juicy w-${a.where} ${a.id === value ? 'on' : ''}`} onClick={() => onPick(a)}>
            <img src={portrait(a.bot)} alt="" />
            <b title={a.name}>{a.id.startsWith('local:') && loaded.has(a.name) ? '🟢 ' : ''}{a.name}</b>
            <small>{a.cls}</small>
          </button>
        ))}
      </div>
      <h3>PC power</h3>
      {!pc && <p className="muted">Can't reach the RUDY server.</p>}
      {pc?.gpu && <Meter label={`🎮 ${pc.gpu.name.replace('NVIDIA GeForce ', '')} memory`} used={pc.gpu.mem_used_gb} total={pc.gpu.mem_total_gb} unit="GB" color="#22c55e" />}
      {pc?.gpu && <Meter label="🎮 GPU busy" used={pc.gpu.util} total={100} unit="%" color="#16a34a" />}
      {pc?.ram && <Meter label="🧠 RAM" used={pc.ram.used_gb} total={pc.ram.total_gb} unit="GB" color="#3b82f6" />}
      {pc && <Meter label={`⚙️ CPU (${pc.cpu_threads} threads)`} used={Math.round(pc.cpu_load ?? 0)} total={100} unit="%" color="#f59e0b" />}
      {pc?.drives?.map((d) => <Meter key={d.drive} label={`💾 Drive ${d.drive} used`} used={Math.round(d.total_gb - d.free_gb)} total={Math.round(d.total_gb)} unit="GB" color="#a855f7" />)}
      {pc && <label className="toggle">
        <input type="checkbox" checked={pc.settings.max_power} onChange={(e) => onToggle(e.target.checked)} />
        <span><b>Max power</b><small>Use the biggest models (up to 32B, GPU + RAM). Slower to start, smarter answers.</small></span>
      </label>}
    </div>
  );
}

function Missions({ missions, onChanged, onToast }: { missions: Mission[]; onChanged: () => void; onToast: (t: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<string>('');
  useEffect(() => {
    if (!open) return;
    setDetail('');
    api.mission(open).then((d) => setDetail(d.result?.blocker ?? '')).catch(() => setDetail(''));
  }, [open]);
  const act = (id: string, a: 'retry' | 'cancel') => api.missionAction(id, a)
    .then(() => { onToast(a === 'retry' ? '🔁 Mission restarted' : '🛑 Mission cancelled'); onChanged(); })
    .catch((e) => onToast(`⚠️ ${(e as Error).message}`));
  const sorted = [...missions].sort((a, b) => Number(ACTIVE.has(b.status)) - Number(ACTIVE.has(a.status)) || (b.updated ?? 0) - (a.updated ?? 0)).slice(0, 40);
  return (
    <div className="stack">
      <p className="muted">Jobs your RUDY bots run on their own: school checks, health checks, builds.</p>
      {!sorted.length && <p className="muted">No missions yet.</p>}
      <ul className="list missions">
        {sorted.map((m) => (
          <li key={m.id} className={`s-${m.status}`}>
            <button className="grow" onClick={() => setOpen((o) => (o === m.id ? null : m.id))}>
              <span className="m-top"><b>{missionName(m.playbook)}</b><em>{m.status}</em></span>
              <div className="bar"><i style={{ width: `${m.total_steps ? Math.round((m.step / m.total_steps) * 100) : 0}%` }} /></div>
              <small>{m.worker ?? m.department ?? 'bot'} · step {m.step}/{m.total_steps || '?'}{m.updated ? ` · ${ago(m.updated)}` : ''}</small>
              {open === m.id && detail && <p className="blocker">⚠️ {detail}</p>}
            </button>
            {open === m.id && m.status !== 'done' && m.status !== 'cancelled' && (
              <div className="m-actions">
                <button className="chunky juicy" style={{ ['--c' as string]: '#22c55e' }} onClick={() => act(m.id, 'retry')}>🔁 Retry</button>
                <button className="chunky juicy" style={{ ['--c' as string]: '#ef4444' }} onClick={() => act(m.id, 'cancel')}>🛑 Cancel</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PhonePanel({ phone }: { phone: Phone | null }) {
  if (!phone) return <p className="muted">Can't reach the texting service right now.</p>;
  const pieces: [string, string][] = [['jarvis', 'RUDY brain'], ['gate', 'Message gate'], ['tunnel', 'Internet link']];
  return (
    <div className="stack">
      {phone.replies_blocked
        ? <div className="banner warn">📵 Your phone is opted out, so RUDY can't text back. Text <b>START</b> to RUDY's number to turn replies back on.</div>
        : phone.ready ? <div className="banner ok">✅ Text RUDY's number from your phone and the answer comes back here and on your phone.</div>
          : <div className="banner bad">⚠️ Part of the texting link is down. Restart RUDY Command to fix it.</div>}
      <div className="pieces">{pieces.map(([k, label]) => <span key={k} className={`piece ${phone.pieces[k] ? 'up' : 'down'}`}>{phone.pieces[k] ? '🟢' : '🔴'} {label}</span>)}</div>
      <h3>Recent texts (newest first)</h3>
      {!phone.messages.length && <p className="muted">No texts yet.</p>}
      <div className="thread">
        {phone.messages.slice(-30).reverse().map((m, i) => (
          <div key={i} className={`sms ${m.role === 'user' ? 'me' : 'rudy'}`}>
            {m.photo && <span>📷 </span>}{m.text}
            <small>{new Date(m.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
              {m.role !== 'user' && m.delivered ? ` · ${m.delivered === 'DELIVERED' ? 'delivered' : m.delivered === 'ERROR' ? 'not sent' : m.delivered.toLowerCase()}` : ''}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

function Settings({ pc, onChange, onClear }: { pc: Pc | null; onChange: (s: Partial<Pc['settings']>) => void; onClear: () => void }) {
  return (
    <div className="stack">
      <label className="toggle">
        <input type="checkbox" checked={pc?.settings.cloud_fallback ?? true} onChange={(e) => onChange({ cloud_fallback: e.target.checked })} />
        <span><b>Free cloud backup</b><small>If no local model can answer, try a free cloud model. Private questions never leave your PC.</small></span>
      </label>
      <label className="toggle">
        <input type="checkbox" checked={pc?.settings.max_power ?? false} onChange={(e) => onChange({ max_power: e.target.checked })} />
        <span><b>Max power</b><small>Always use the biggest local models.</small></span>
      </label>
      <h3>How RUDY picks an AI</h3>
      <ul className="plain">
        <li><b>✨ Auto</b> runs on your PC: a fast model for everyday chat, a coding model for code, a thinking model for research.</li>
        <li><b>🟠 Claude</b> uses your own Claude plan. Pick it under Choose your AI when you want the strongest answer.</li>
        <li><b>☁️ Free cloud</b> uses free big models online. Nothing private is sent.</li>
      </ul>
      <a className="muted" href="/legacy" target="_blank" rel="noreferrer">Open the old RUDY dashboard ↗</a>
      <button className="big danger juicy" onClick={onClear}>Delete all chats</button>
    </div>
  );
}
