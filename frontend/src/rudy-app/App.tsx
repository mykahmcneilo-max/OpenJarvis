import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api, streamChat, type Attachment, type Catalog, type FileHit, type Mode, type Msg, type Pc } from './api';
import { BUILDINGS, type BuildingId } from './buildings';

// RUDY Command (user, 2026-12-13): one chat box like Claude, on top of the 3D island. Every building is a
// real part of the app. Local models first; Claude and the free cloud models are one pick away.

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
const whereIcon = (w?: string) => (w === 'claude' ? '🟠' : w === 'cloud' ? '☁️' : '🖥️');

export function App() {
  const [chats, setChats] = useState<Chat[]>(loadChats);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<Mode>('auto');
  const [model, setModel] = useState(() => localStorage.getItem('rudy.model') || 'auto');
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [busy, setBusy] = useState<null | 'loading' | 'thinking' | 'writing'>(null);
  const [panel, setPanel] = useState<BuildingId | null>(null);
  const [showChat, setShowChat] = useState(true);
  const [toast, setToast] = useState('');
  const [pc, setPc] = useState<Pc | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const abort = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const chat = chats.find((c) => c.id === currentId) ?? null;
  const messages = chat?.messages ?? [];

  useEffect(() => { localStorage.setItem(STORE, JSON.stringify(chats.slice(0, 200))); }, [chats]);
  useEffect(() => { localStorage.setItem('rudy.model', model); }, [model]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 2600); return () => clearTimeout(t); } }, [toast]);
  const refreshPc = useCallback(() => api.pc().then(setPc).catch(() => setPc(null)), []);
  useEffect(() => {
    refreshPc(); api.models().then(setCatalog).catch(() => undefined);
    const t = setInterval(refreshPc, panel === 'power' ? 3000 : 20000);
    return () => clearInterval(t);
  }, [refreshPc, panel]);
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight }); }, [messages]);
  useEffect(() => { box.current?.focus(); }, [currentId]);
  // Load the everyday model onto the GPU as soon as the app opens, so the first answer starts fast.
  useEffect(() => { api.warm(model, mode).catch(() => undefined); }, [model, mode]);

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

  function pick(id: BuildingId) {
    if (id === 'research' || id === 'build') {
      const m: Mode = id === 'research' ? 'research' : 'code';
      setMode(m); setPanel(null); setToast(m === 'code' ? '🛠️ Workshop: code mode on' : '🔭 Research: deep-thinking mode on');
      box.current?.focus();
      return;
    }
    setPanel((p) => (p === id ? null : id));
  }

  function newChat() { abort.current?.abort(); setCurrentId(null); setPanel(null); setMode('auto'); setShowChat(true); }

  const status = !pc ? { dot: 'red', text: 'RUDY server offline' }
    : !pc.ollama ? { dot: 'amber', text: 'Local models offline (Ollama)' }
      : { dot: 'green', text: `Local AI ready · ${pc.gpu?.name.replace('NVIDIA GeForce ', '') ?? `${pc.cpu_threads} CPU threads`}` };

  return (
    <div className={`app ${panel ? 'has-drawer' : ''}`}>
      <Suspense fallback={<div className="island island-fallback" />}>
        <Island active={panel} onPick={pick} />
      </Suspense>

      <header className="topbar">
        <button className="brand" onClick={newChat} title="New chat">🏝️ RUDY</button>
        <span className="pill status"><i className={`dot ${status.dot}`} />{status.text}</span>
        <div className="spacer" />
        {messages.length > 0 && <button className="pill btn" onClick={() => setShowChat((v) => !v)}>{showChat ? '🏝️ Show island' : '💬 Show chat'}</button>}
        <button className="pill btn" onClick={newChat}>＋ New chat</button>
      </header>

      <nav className="hotbar" aria-label="Buildings">
        {BUILDINGS.map((b) => {
          const on = panel === b.id || (b.id === 'research' && mode === 'research') || (b.id === 'build' && mode === 'code');
          return <button key={b.id} title={b.hint} className={on ? 'on' : ''} style={{ ['--c' as string]: b.color }} onClick={() => pick(b.id)}>
            <span>{b.emoji}</span>{b.label}</button>;
        })}
      </nav>

      {panel && (
        <aside className="drawer" style={{ ['--accent' as string]: BUILDINGS.find((b) => b.id === panel)!.color }}>
          <div className="drawer-head">
            <h2>{BUILDINGS.find((b) => b.id === panel)!.emoji} {BUILDINGS.find((b) => b.id === panel)!.label}</h2>
            <button className="x" onClick={() => setPanel(null)} aria-label="Close">✕</button>
          </div>
          {panel === 'chat' && <History chats={chats} current={currentId} onOpen={(id) => { setCurrentId(id); setPanel(null); setShowChat(true); }}
            onNew={newChat} onDelete={(id) => { setChats((cs) => cs.filter((c) => c.id !== id)); if (id === currentId) setCurrentId(null); }} />}
          {panel === 'files' && <Files onAttach={(a) => { setAttachment(a); setPanel(null); setToast(`📎 ${a.name} added. Ask anything about it.`); box.current?.focus(); }} />}
          {panel === 'power' && <Power pc={pc} onToggle={(v) => api.settings({ max_power: v }).then(refreshPc)} />}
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
            placeholder={mode === 'code' ? 'Describe the code you need…' : mode === 'research' ? 'What should I research?' : 'Message RUDY…'}
            style={{ height: Math.min(220, 26 + 22 * Math.max(1, input.split('\n').length)) }} />
          <div className="row">
            <div className="modes">
              {MODES.map((m) => (
                <button key={m.id} title={m.tip} className={`mode ${mode === m.id ? 'on' : ''} m-${m.id}`} onClick={() => setMode(m.id)}>{m.emoji} {m.label}</button>
              ))}
            </div>
            <ModelPicker value={model} onChange={setModel} catalog={catalog} />
            {busy ? <button className="send stop" onClick={() => abort.current?.abort()} title="Stop">■</button>
              : <button className="send" onClick={() => void send()} disabled={!input.trim()} title="Send (Enter)">➤</button>}
          </div>
        </div>
        {!messages.length && <div className="suggest">{SUGGEST.map((s) => <button key={s} onClick={() => void send(s)}>{s}</button>)}</div>}
      </section>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function ModelPicker({ value, onChange, catalog }: { value: string; onChange: (v: string) => void; catalog: Catalog | null }) {
  return (
    <select className="picker" value={value} onChange={(e) => onChange(e.target.value)} title="Which AI answers">
      <option value="auto">✨ Auto · best local model</option>
      {catalog?.claude && <option value="claude">🟠 Claude</option>}
      <optgroup label="On this PC (free, private)">
        {(catalog?.local ?? []).filter((m) => !/rudy-|vl:/.test(m.name)).map((m) => <option key={m.name} value={`local:${m.name}`}>🖥️ {m.name} · {m.gb} GB</option>)}
      </optgroup>
      <optgroup label="Free cloud">
        <option value="cloud">☁️ Best free cloud model</option>
        {(catalog?.cloud ?? []).map((m) => <option key={m} value={`cloud:${m}`}>☁️ {m}</option>)}
      </optgroup>
    </select>
  );
}

function Bubble({ m, live, busy }: { m: Msg; live: boolean; busy: string | null }) {
  if (m.role === 'user') return <div className="msg user">{m.file && <div className="filetag">📎 {m.file}</div>}{m.text}</div>;
  return (
    <div className={`msg bot ${m.error ? 'err' : ''}`}>
      {m.model && <div className="meta" title={m.why}>{whereIcon(m.where)} {m.model}{m.secs != null && ` · ${m.secs}s`}{m.tps ? ` · ${m.tps} tok/s` : ''}</div>}
      {m.text ? <Markdown text={m.text} /> : live && <div className="typing">{busy === 'thinking' ? 'Thinking it through' : 'Warming up the model'}<span>.</span><span>.</span><span>.</span></div>}
      {!live && m.text && !m.error && <button className="copy" onClick={() => navigator.clipboard.writeText(m.text)}>Copy</button>}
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
      <button className="big" onClick={onNew}>＋ Start a new chat</button>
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

function Power({ pc, onToggle }: { pc: Pc | null; onToggle: (v: boolean) => void }) {
  const loaded = useMemo(() => new Set(pc?.loaded.map((m) => m.name)), [pc]);
  if (!pc) return <p className="muted">Can't reach the RUDY server.</p>;
  return (
    <div className="stack">
      {pc.gpu && <Meter label={`🎮 ${pc.gpu.name.replace('NVIDIA GeForce ', '')} memory`} used={pc.gpu.mem_used_gb} total={pc.gpu.mem_total_gb} unit="GB" color="#22c55e" />}
      {pc.gpu && <Meter label="🎮 GPU busy" used={pc.gpu.util} total={100} unit="%" color="#16a34a" />}
      {pc.ram && <Meter label="🧠 RAM" used={pc.ram.used_gb} total={pc.ram.total_gb} unit="GB" color="#3b82f6" />}
      <Meter label={`⚙️ CPU (${pc.cpu_threads} threads)`} used={Math.round(pc.cpu_load ?? 0)} total={100} unit="%" color="#f59e0b" />
      {pc.drives?.map((d) => <Meter key={d.drive} label={`💾 Drive ${d.drive} used`} used={d.total_gb - d.free_gb} total={d.total_gb} unit="GB" color="#a855f7" />)}
      <label className="toggle">
        <input type="checkbox" checked={pc.settings.max_power} onChange={(e) => onToggle(e.target.checked)} />
        <span><b>Max power</b><small>Use the biggest models (up to 32B, GPU + RAM). Slower to start, smarter answers.</small></span>
      </label>
      <h3>Models on this PC</h3>
      <ul className="models">
        {pc.models.map((m) => <li key={m.name}><span>{loaded.has(m.name) ? '🟢' : '⚪'} {m.name}</span><small>{m.gb} GB{loaded.has(m.name) ? ' · ready' : ''}</small></li>)}
      </ul>
      <p className="muted">🟢 ready means it's already loaded on the GPU, so it answers instantly.</p>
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
        <li><b>🟠 Claude</b> uses your own Claude plan. Pick it in the model menu when you want the strongest answer.</li>
        <li><b>☁️ Free cloud</b> uses free big models online. Nothing private is sent.</li>
      </ul>
      <button className="big danger" onClick={onClear}>Delete all chats</button>
    </div>
  );
}
