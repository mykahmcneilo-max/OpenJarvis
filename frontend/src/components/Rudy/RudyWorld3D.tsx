import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import type { RudyMission } from '../../lib/rudy-feed';
import { FLOOR_ASSIGNMENT_LIMIT } from './floor-layout';
import { RudyAskWidget } from './RudyAskWidget';
import { RudyForces } from './RudyForces';
import type { Say } from './RudyReplyBubbles';
import { RudyProgress } from './RudyProgress';
import { OfficeScene, officeCamera } from './RudyOffice';
import { emoteFor, etaText, planOffice, questColor, questsFor } from './office-layout';
import { hasWebGL, Inspector, PerfProbe, type Focus, type Hover } from './rudy-3d-kit';

// RUDY Office (replaces the island battle map): the live missions as an agent office, after the Pixel Agents /
// BagIdea Office concept. Same props as RudyFloor so the page can swap them.

type Mode = 'office';

const noop = () => undefined;

function readMode(): Mode {
  return 'office';
}

export function RudyWorld3D({ missions, selectedId, onSelect, onStationSelect, onUnavailable, immersive = false, detail, onCloseDetail }: {
  /** Full details for the selected bot, shown as a glass sheet inside the world (immersive mode). */
  detail?: ReactNode; onCloseDetail?: () => void;
  /** Command home screen: the world fills the window, no app sidebar; everything else lives in the glass menu. */
  immersive?: boolean;
  missions: RudyMission[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onStationSelect: (id: string) => void;
  onUnavailable: () => void;
}) {
  const [hover, setHover] = useState<Hover>(null);
  const [mode] = useState<Mode>(readMode);
  const [focus, setFocus] = useState<Focus>(null);
  const [forces, setForces] = useState(false);
  const [progress, setProgress] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [openSignal, setOpenSignal] = useState(0);
  const [, setSay] = useState<Say>({ lines: [], typing: false });
  // Keyboard focus shows the same glass inspector as hover (prompt v3: hover or keyboard focus).
  const [keyInspect, setKeyInspect] = useState(false);
  // The keyboard inspector is a pop-up, not a fixture: it closes after 6 s or as soon as the pointer moves on the map.
  useEffect(() => {
    if (!keyInspect) return;
    const t = window.setTimeout(() => setKeyInspect(false), 6000);
    return () => window.clearTimeout(t);
  }, [keyInspect, selectedId]);
  const [full, setFull] = useState(immersive);
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const supported = useMemo(hasWebGL, []);
  useEffect(() => { if (!supported) onUnavailable(); }, [supported, onUnavailable]);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const selected = missions.find((m) => m.id === selectedId);
  const shown = useMemo(() => missions.slice(0, FLOOR_ASSIGNMENT_LIMIT), [missions]);
  const cam = useMemo(() => officeCamera(planOffice(shown)), [shown]);
  const fly = (at: [number, number, number]) => setFocus((f) => ({ at, n: (f?.n ?? 0) + 1 })); const mapView = () => setFocus((f) => ({ at: cam.target, pos: cam.position, n: (f?.n ?? 0) + 1 }));

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // One Esc dismisses the keyboard inspector and leaves full window together.
    if (event.key === 'Escape' && (progress || keyInspect || menuOpen || (full && !immersive))) {
      event.preventDefault(); setKeyInspect(false); setMenuOpen(false); setProgress(false); if (!immersive) setFull(false); return;
    }
    // W4: M, or Esc with nothing open, flies back to the whole-base map view (only when the 3D view itself has focus).
    if ((event.key === 'm' || event.key === 'M' || event.key === 'Escape') && event.target === event.currentTarget) {
      event.preventDefault(); mapView(); return;
    }
    if (!missions.length || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
    event.preventDefault();
    const i = missions.findIndex((m) => m.id === selectedId);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    onSelect(missions[(i + step + missions.length) % missions.length].id);
    setKeyInspect(true);
  }

  if (!supported) return null;
  const view = (
    <div className={`${full ? 'fixed inset-0 z-[9999] h-screen' : 'relative h-[min(72vh,52rem)] min-h-[30rem] rounded-lg'} w-full overflow-hidden bg-[#bfe0f2] outline-none focus-visible:ring-2 focus-visible:ring-[#38e1ff]`}
      tabIndex={0} role="application" onKeyDown={onKeyDown} onPointerMove={() => keyInspect && setKeyInspect(false)}
      aria-label="RUDY Office 3D view: every bot at its desk, bots that need a yes in Approvals, idle bots in the Lounge. Use the left and right arrow keys to step through workers; the worker list button shows every worker as text. Double-click a building for street view; press M or Esc for the map view.">
      <Canvas key={mode} shadows="soft" dpr={[1, 1.75]} frameloop={visible ? 'always' : 'never'}
        camera={{ position: cam.position, fov: cam.fov, near: 0.1, far: 400 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; }}
        onPointerMissed={() => setHover(null)}>
        <OfficeScene missions={shown} selectedId={selectedId} onSelect={onSelect} onStationSelect={onStationSelect}
          hover={hover} setHover={setHover} reduced={reduced} focus={focus} onFocus={fly} />
        <PerfProbe onSample={noop} />
      </Canvas>
      <Inspector hover={hover} selected={hover || keyInspect ? selected : undefined} missions={missions} />
      <RudyAskWidget missions={missions} onOpen={onSelect} onOpenChange={setAskOpen} openSignal={openSignal} onSay={setSay} />
      {progress && <RudyProgress missions={missions} onOpenMission={onSelect} onClose={() => setProgress(false)} />}
      {forces && <RudyForces onClose={() => setForces(false)} />}
      <OfficeChip missions={shown} total={missions.length} />{!detail && <QuestTracker missions={missions} onOpen={onSelect} />}
      {detail && <aside aria-label="Selected bot" tabIndex={0} className="rudy-reveal pointer-events-auto absolute bottom-4 left-3 top-20 z-10 w-[24rem] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-3xl border border-[#c9b880]/25 bg-[#191c13]/92 text-[#f1ead6] shadow-[0_20px_60px_rgba(0,0,0,0.55)] backdrop-blur-2xl">
        {onCloseDetail && <button type="button" onClick={onCloseDetail} aria-label="Close details" className="sticky top-2 z-10 float-right m-2 rounded-full border border-white/15 bg-[#24252b] px-2.5 py-1 text-sm text-white hover:bg-[#30323a]">✕</button>}
        {detail}
      </aside>}
      {/* Glass drop-down (user: "no sidebars, just the world, a glass drop-down at the side with all the stuff"). */}
      <div className="pointer-events-none absolute right-3 top-3 flex flex-col items-end gap-2"> <button type="button" onClick={mapView} title="Back to the whole base (M or Esc)" className="pointer-events-auto rounded-full border border-[#c9b880]/30 bg-[#191c13]/92 px-4 py-2 text-sm font-semibold tracking-[0.12em] text-[#f1ead6] shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-xl hover:bg-[#24252b]">⌖ MAP VIEW</button>
        <button type="button" aria-expanded={menuOpen} aria-controls="rudy-glass-menu" onClick={() => setMenuOpen((v) => !v)}
          className="pointer-events-auto rounded-full border border-[#c9b880]/30 bg-[#191c13]/92 px-4 py-2 text-sm font-semibold tracking-[0.12em] text-[#f1ead6] shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-xl hover:bg-[#24252b]">
          {menuOpen ? '✕ CLOSE' : '☰ ORDERS'}
        </button>
        {menuOpen && <nav id="rudy-glass-menu" aria-label="Command menu"
          className="rudy-reveal pointer-events-auto w-64 space-y-1 rounded-3xl border border-[#c9b880]/25 bg-[#191c13]/94 p-2 text-sm text-[#f1ead6] shadow-[0_20px_60px_rgba(0,0,0,0.55)] backdrop-blur-2xl focus-visible:ring-2 focus-visible:ring-[#38e1ff]">
          <button type="button" aria-pressed={progress} onClick={() => { setProgress((v) => !v); setMenuOpen(false); }}
            className={`flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-left ${progress ? 'bg-white text-[#111216]' : 'hover:bg-white/10'}`}><i className="size-2 shrink-0 rounded-full bg-[#a6ff7a]" />Sitrep · who's on what</button>
          <button type="button" aria-pressed={forces} onClick={() => setForces((v) => !v)}
            className={`flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-left ${forces ? 'bg-white text-[#111216]' : 'hover:bg-white/10'}`}><i className="size-2 shrink-0 rounded-full bg-[#ffb347]" />Armory · models and usage</button>
          {/* No dashboard pages (user, 2026-12-04): only Settings leaves the office. */}
          <div className="my-1 h-px bg-white/10" />
          <button type="button" onClick={() => { setMenuOpen(false); setFull(false); navigate('/settings'); }} title="Open settings" aria-label="Open settings"
            className="flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-left text-white/75 hover:bg-white/10"><i className="size-2 shrink-0 rounded-full bg-white/40" />Settings</button>
          {!immersive && <button type="button" aria-pressed={full} onClick={() => setFull((v) => !v)} aria-label={full ? 'Exit full window (Esc)' : 'Open full window'}
            className="w-full rounded-2xl px-3 py-2 text-left hover:bg-white/10">{full ? 'Exit full window' : 'Open full window'}</button>}
        </nav>}
      </div>
    </div>
  );
  return full ? createPortal(view, document.body) : view;
}

/** U1 quest tracker: frosted-glass card under the status pills, the busiest missions as quests (step n of N). */ function QuestTracker({ missions, onOpen }: { missions: RudyMission[]; onOpen?: (id: string) => void }) { const quests = questsFor(missions); if (!quests.length) return null; return (<section aria-label="Quest tracker" className="pointer-events-none absolute left-3 top-16 z-[4] w-72 space-y-2 rounded-3xl border border-white/20 bg-white/10 p-3 text-[#f1ead6] shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_12px_40px_rgba(0,0,0,0.45)] backdrop-blur-2xl backdrop-saturate-150"><p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#d6c9a0]/80">Quests</p>{quests.map((q) => (<button type="button" key={q.id} onClick={() => onOpen?.(q.id)} title="Open this mission" className="pointer-events-auto block w-full rounded-2xl bg-black/25 px-3 py-2 text-left transition-colors hover:bg-black/40 focus-visible:outline-2 focus-visible:outline-[#a6ff7a]"><p className="flex items-center gap-1.5 truncate text-sm font-semibold capitalize"><span aria-hidden="true" className="w-4 shrink-0 text-center text-[#a6ff7a]">{emoteFor(q.status) || '●'}</span>{q.title}</p><p className="truncate text-xs text-white/70">{q.building} · {q.worker}</p><div className="mt-1.5 flex items-center gap-2 text-[11px] tabular-nums text-white/70"><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15"><span className="block h-full" style={{ background: questColor(q.status), width: Math.round((q.step / q.total) * 100) + '%' }} /></span>{etaText(q.step, q.total)}</div></button>))}</section>); } /** Status pills, top left: the base at a glance, in army wording and military time. */
function OfficeChip({ missions, total }: { missions: RudyMission[]; total: number }) {
  const count = (pred: (s: string) => boolean) => missions.filter((m) => pred(m.status)).length;
  const working = count((s) => s === 'working');
  const waiting = count((s) => s === 'waiting' || s === 'blocked' || s === 'reviewing');
  const idle = count((s) => s === 'queued');
  const done = count((s) => s === 'done');
  const d = new Date();
  const hrs = `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')} HRS`;
  const pill = 'flex items-center gap-1.5 rounded-full border border-[#c9b880]/30 bg-[#191c13]/92 px-3 py-1.5 uppercase tracking-[0.08em] shadow-[0_8px_24px_rgba(0,0,0,0.5)] backdrop-blur-xl';
  return (
    <div role="status" aria-live="polite" aria-label="RUDY command status" className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2 text-[13px] font-semibold tabular-nums text-[#f1ead6]" style={{ fontFamily: 'Bahnschrift, "Segoe UI", system-ui, sans-serif' }}>
      <span className={pill}><span className="tracking-[0.18em]" style={{ fontFamily: 'Stencil, Impact, sans-serif', fontWeight: 400 }}>RUDY COMMAND</span><span className="font-medium text-[#d6c9a0]/70">{hrs}</span></span>
      <span className={pill}><i className="size-2 rounded-full bg-[#a6ff7a]" />{working} on duty</span>
      <span className={pill}><i className="size-2 rounded-full bg-[#ffb347]" />{waiting} awaiting orders</span>
      <span className={pill}><i className="size-2 rounded-full bg-[#c9b880]" />{idle} at ease</span>
      <span className={pill}><span className="h-1.5 w-16 overflow-hidden rounded-full bg-[#2a2f1f]"><span className="block h-full bg-[#a6ff7a]" style={{ width: `${missions.length ? Math.round((done / missions.length) * 100) : 0}%` }} /></span>{done} done</span>
      <span className={pill}><i className="size-2 rounded-full bg-[#9bd14b]" />$0.00 supply spend</span>
      {total > missions.length && <span className={`${pill} font-medium text-[#d6c9a0]/70`}>{missions.length} of {total} deployed</span>}
    </div>
  );
}

export default RudyWorld3D;
