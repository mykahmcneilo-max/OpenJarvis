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
import { planOffice } from './office-layout';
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
  const fly = (at: [number, number, number]) => setFocus((f) => ({ at, n: (f?.n ?? 0) + 1 }));

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // One Esc dismisses the keyboard inspector and leaves full window together.
    if (event.key === 'Escape' && (progress || keyInspect || menuOpen || (full && !immersive))) {
      event.preventDefault(); setKeyInspect(false); setMenuOpen(false); setProgress(false); if (!immersive) setFull(false); return;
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
    <div className={`${full ? 'fixed inset-0 z-[9999] h-screen' : 'relative h-[min(72vh,52rem)] min-h-[30rem] rounded-lg'} w-full overflow-hidden bg-[#2a201b] outline-none focus-visible:ring-2 focus-visible:ring-[#38e1ff]`}
      tabIndex={0} role="application" onKeyDown={onKeyDown} onPointerMove={() => keyInspect && setKeyInspect(false)}
      aria-label="RUDY Office 3D view: every bot at its desk, bots that need a yes in Approvals, idle bots in the Lounge. Use the left and right arrow keys to step through workers; the worker list button shows every worker as text.">
      <Canvas key={mode} shadows="soft" dpr={[1, 1.75]} frameloop={visible ? 'always' : 'never'}
        camera={{ position: cam.position, fov: cam.fov, near: 0.1, far: 400 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.25; }}
        onPointerMissed={() => setHover(null)}>
        <OfficeScene missions={shown} selectedId={selectedId} onSelect={onSelect} onStationSelect={onStationSelect}
          hover={hover} setHover={setHover} reduced={reduced} focus={focus} onFocus={fly} />
        <PerfProbe onSample={noop} />
      </Canvas>
      <Inspector hover={hover} selected={hover || keyInspect ? selected : undefined} missions={missions} />
      <RudyAskWidget missions={missions} onOpen={onSelect} onOpenChange={setAskOpen} openSignal={openSignal} onSay={setSay} />
      {progress && <RudyProgress missions={missions} onOpenMission={onSelect} onClose={() => setProgress(false)} />}
      {forces && <RudyForces onClose={() => setForces(false)} />}
      <OfficeChip missions={shown} total={missions.length} />
      {detail && <aside aria-label="Selected bot" tabIndex={0} className="rudy-reveal pointer-events-auto absolute bottom-4 left-3 top-24 z-10 w-[24rem] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-3xl shadow-2xl">
        {onCloseDetail && <button type="button" onClick={onCloseDetail} aria-label="Close details" className="sticky top-2 z-10 float-right m-2 rounded-full bg-[#0b1726]/80 px-2.5 py-1 text-sm text-white hover:bg-[#0b1726]">✕</button>}
        {detail}
      </aside>}
      {/* Glass drop-down (user: "no sidebars, just the world, a glass drop-down at the side with all the stuff"). */}
      <div className="pointer-events-none absolute right-3 top-12 flex flex-col items-end gap-2">
        <button type="button" aria-expanded={menuOpen} aria-controls="rudy-glass-menu" onClick={() => setMenuOpen((v) => !v)}
          className="pointer-events-auto rounded-2xl border border-white/30 bg-white/15 px-3 py-1.5 text-sm font-semibold text-white shadow-lg backdrop-blur-xl hover:bg-white/25">
          {menuOpen ? '✕ Close' : '☰ Menu'}
        </button>
        {menuOpen && <nav id="rudy-glass-menu" aria-label="Command menu"
          className="rudy-reveal pointer-events-auto w-60 space-y-1 rounded-3xl border border-white/30 bg-[#0b1726]/55 p-3 text-sm text-white shadow-2xl backdrop-blur-2xl">
          <button type="button" aria-pressed={progress} onClick={() => { setProgress((v) => !v); setMenuOpen(false); }}
            className={`w-full rounded-xl px-3 py-2 text-left ${progress ? 'bg-[#4cd0a0] text-[#0b1726]' : 'bg-white/10 hover:bg-white/20'}`}>Progress · what is done and what bots can do</button>
          <button type="button" aria-pressed={forces} onClick={() => setForces((v) => !v)}
            className={`w-full rounded-xl px-3 py-2 text-left ${forces ? 'bg-[#ffc94d] text-[#0b1726]' : 'bg-white/10 hover:bg-white/20'}`}>Forces · models and usage</button>
          <p className="px-2 pb-1 pt-2 text-[11px] uppercase tracking-[0.2em] text-white/70">Go to</p>
          {([['Missions', '/missions'], ['Intelligence', '/intelligence'], ['Settings', '/settings']] as const).map(([label, to]) => (
            <button key={to} type="button" onClick={() => { setMenuOpen(false); setFull(false); navigate(to); }}
              className="w-full rounded-xl bg-white/10 px-3 py-2 text-left hover:bg-white/20">{label}</button>
          ))}
          {!immersive && <button type="button" aria-pressed={full} onClick={() => setFull((v) => !v)} aria-label={full ? 'Exit full window (Esc)' : 'Open full window'}
            className="w-full rounded-xl bg-white/10 px-3 py-2 text-left hover:bg-white/20">{full ? 'Exit full window' : 'Open full window'}</button>}
        </nav>}
      </div>
    </div>
  );
  return full ? createPortal(view, document.body) : view;
}

/** Glass status chip, top left: what the office is doing right now. */
function OfficeChip({ missions, total }: { missions: RudyMission[]; total: number }) {
  const count = (pred: (s: string) => boolean) => missions.filter((m) => pred(m.status)).length;
  const working = count((s) => s === 'working');
  const waiting = count((s) => s === 'waiting' || s === 'blocked' || s === 'reviewing');
  const idle = count((s) => s === 'queued');
  return (
    <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-3 rounded-2xl border border-white/40 bg-white/15 px-4 py-2 text-white shadow-[0_8px_30px_rgba(20,10,4,0.35)] backdrop-blur-xl">
      <span className="font-serif text-base tracking-wide">RUDY Office</span>
      <span className="h-4 w-px bg-white/40" />
      <span className="flex items-center gap-1.5 text-xs"><i className="size-2 rounded-full bg-[#ffb347]" />{working} working</span>
      <span className="flex items-center gap-1.5 text-xs"><i className="size-2 rounded-full bg-[#f5d76e]" />{waiting} need a yes</span>
      <span className="flex items-center gap-1.5 text-xs"><i className="size-2 rounded-full bg-[#8aa0c8]" />{idle} in the lounge</span>
      <span className="text-xs text-white/70">{missions.length} of {total} shown</span>
    </div>
  );
}

export default RudyWorld3D;
