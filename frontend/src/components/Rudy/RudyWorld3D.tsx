import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import type { RudyMission } from '../../lib/rudy-feed';
import { openJarvisPanel } from '../../lib/jarvis-panel-event';
import { FLOOR_ASSIGNMENT_LIMIT } from './floor-layout';
import { CutawayScene, cutawayCamera } from './RudyCutaway';
import { RudyAskWidget } from './RudyAskWidget';
import { RudyForces } from './RudyForces';
import { RudyGeneral, RudyGeneralOverlay } from './RudyGeneral';
import type { Say } from './RudyReplyBubbles';
import { IntroSweep, RudyBurst, RudySea } from './RudyAmbience';
import { newlyDone } from './wow';
import { RudyProgress } from './RudyProgress';
import { Controls, hasWebGL, Inspector, PerfProbe, SkyFx, skyFor, type Focus, type Hover, type Sky } from './rudy-3d-kit';
import { RudyTown, TOWN_HOME_CAM } from './RudyTown';
import { TownBuildingCard, TownMinimap } from './RudyTownPanels';
import { BUILDINGS, GUARDIAN, crew, lots, type BuildingId, type TownBot } from './town-plan';

// RUDY Command 3D. The world is RUDY Town (2026-12-15): Command HQ on a plaza, nine function buildings round a ring
// road, and every bot walks the roads between the buildings its mission needs. The old islands, city, harbor,
// embassies and base props are gone from the scene. Same props as RudyFloor so the page can swap them.

type Mode = 'cutaway' | 'field';
const noop = () => undefined;
const HOME_CAM = TOWN_HOME_CAM;
const LOTS = lots();
const lotPos = (id: BuildingId) => LOTS.find((l) => l.id === id)!;

function TownScene({ shown, selectedId, onSelect, setHover, reduced, focus, sky, general, picked, onPick, onGuardian }: {
  shown: TownBot[]; selectedId: string | null; onSelect: (id: string) => void;
  setHover: (h: Hover) => void; reduced: boolean; focus: Focus; sky: Sky;
  general: { overlay: RefObject<HTMLDivElement | null>; onOpen: () => void };
  picked: BuildingId | null; onPick: (id: BuildingId | null) => void; onGuardian: () => void;
}) {
  // Celebrate missions that just finished: a spark fountain at the Barracks door (never on first load).
  const seen = useRef<Map<string, string>>(new Map());
  const [bursts, setBursts] = useState<{ id: string; at: [number, number, number] }[]>([]);
  useEffect(() => {
    const done = newlyDone(seen.current, shown.map((m) => ({ id: m.id, status: m.status })));
    seen.current = new Map(shown.map((m) => [m.id, m.status]));
    if (!done.length || reduced) return;
    const d = lotPos('barracks').door;
    setBursts((b) => [...b, ...done.slice(0, 3).map((id) => ({ id: `${id}-${Date.now()}`, at: [d[0], 0, d[1]] as [number, number, number] }))]);
  }, [shown, reduced]);
  const dropBurst = useCallback((id: string) => setBursts((b) => b.filter((x) => x.id !== id)), []);
  return (
    <>
      <color attach="background" args={['#a9cfe6']} />
      <fog attach="fog" args={['#a9cfe6', 260, 700]} />
      <RudySea reduced={reduced} />
      <hemisphereLight args={['#e4f3ff', '#4a3a28', 0.7 + sky.light * 0.5]} />
      <SkyFx sky={sky} reduced={reduced} box={{ x: 90, y0: 0, y1: 40, z0: -90, z1: 90 }} />
      <directionalLight position={[-40, 70, 30]} intensity={1.3 + sky.light * 1.2} color="#ffe3bd" castShadow shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004} shadow-normalBias={0.03} shadow-camera-left={-90} shadow-camera-right={90} shadow-camera-top={90} shadow-camera-bottom={-90} shadow-camera-far={300} />
      <directionalLight position={[50, 30, -40]} intensity={0.35 + sky.light * 0.25} color="#a9c8ff" />
      <RudyTown missions={shown} selectedId={selectedId} onSelect={onSelect} setHover={setHover} picked={picked} onPick={onPick} reduced={reduced} onGuardian={onGuardian} />
      <RudyGeneral overlay={general.overlay} onOpen={general.onOpen} reduced={reduced} at={[-6.5, 0.05, 11.5]} />
      {bursts.map((b) => <RudyBurst key={b.id} at={b.at} reduced={reduced} onDone={() => dropBurst(b.id)} />)}
      <IntroSweep home={HOME_CAM} reduced={reduced} />
      <Controls focus={focus} focusDistance={36} minDistance={8} maxDistance={300} reduced={reduced} />
    </>
  );
}

function readMode(): Mode {
  // The cutaway "Spire" view is retired: the world map is the only view (a stored 'cutaway' is ignored).
  return 'field';
}

export function RudyWorld3D({ missions, selectedId, onSelect, onStationSelect, onUnavailable, immersive = false, detail, onCloseDetail, menuExtra }: {
  /** Full details for the selected bot, shown as a glass sheet inside the world (immersive mode). */
  detail?: ReactNode; onCloseDetail?: () => void; menuExtra?: ReactNode;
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
  const [say, setSay] = useState<Say>({ lines: [], typing: false });
  const generalOverlay = useRef<HTMLDivElement>(null);
  const openChat = () => setOpenSignal((n) => n + 1);
  const [picked, setPicked] = useState<BuildingId | null>(null);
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
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const supported = useMemo(hasWebGL, []);
  const now = useMemo(() => Date.now() / 1000, [missions]);
  useEffect(() => { if (!supported) onUnavailable(); }, [supported, onUnavailable]);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const selected = missions.find((m) => m.id === selectedId);
  // One figure per bot; bots that worked in the last 90 min are on shift (see crew()).
  const shown = useMemo(() => crew(missions, Date.now(), FLOOR_ASSIGNMENT_LIMIT), [missions]);
  const sky = useMemo(() => {
    const open = missions.slice(0, FLOOR_ASSIGNMENT_LIMIT).filter((m) => m.status !== 'done' && m.status !== 'cancelled');
    return skyFor(new Date().getHours(), 0, open.length) // no stormy 'something is stuck' weather;
  }, [missions]);
  const fly = (at: [number, number, number], dir?: [number, number, number]) => setFocus((f) => ({ at, n: (f?.n ?? 0) + 1, dir }));
  /** Zoom to a building from in front of its door, a little above, so you watch bots go in and out. */
  const flyTo = (id: BuildingId) => {
    const l = lotPos(id); const fx = l.door[0] - l.pos[0]; const fz = l.door[1] - l.pos[1];
    fly([l.pos[0], BUILDINGS[id].height / 3, l.pos[1]], [fx, Math.hypot(fx, fz) * 0.9, fz]);
  };

  /** Face the Cloud Guardian from the front, level with its chest. */
  const flyGuardian = () => fly([GUARDIAN.pos[0], 20, GUARDIAN.pos[1]], [Math.sin(GUARDIAN.yaw), 0.25, Math.cos(GUARDIAN.yaw)]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // One Esc dismisses the keyboard inspector and leaves full window together.
    if (event.key === 'Escape' && (picked || progress || keyInspect || menuOpen || (full && !immersive))) {
      event.preventDefault(); setPicked(null); setKeyInspect(false); setMenuOpen(false); setProgress(false); if (!immersive) setFull(false); return;
    }
    if (!shown.length || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
    event.preventDefault();
    const i = shown.findIndex((m) => m.id === selectedId);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    onSelect(shown[(i + step + shown.length) % shown.length].id);
    setKeyInspect(true);
  }

  if (!supported) return null;
  const cutCam = cutawayCamera(missions, now);
  const view = (
    <div className={`${full ? 'fixed inset-0 z-[9999] h-screen' : 'relative h-[min(72vh,52rem)] min-h-[30rem] rounded-lg'} w-full overflow-hidden bg-[#050b14] outline-none focus-visible:ring-2 focus-visible:ring-[#38e1ff]`}
      tabIndex={0} role="application" onKeyDown={onKeyDown} onPointerMove={() => keyInspect && setKeyInspect(false)}
      aria-label={`RUDY Command, town 3D view. Click a building to see its job and bots. Use the left and right arrow keys to step through the bots.`}>
      <Canvas key={mode} shadows={mode === 'field' ? 'soft' : false} dpr={[1, 1.5]} frameloop={visible ? 'always' : 'never'}
        camera={mode === 'cutaway'
          ? { position: cutCam.position, fov: cutCam.fov, near: 0.5, far: 300 }
          : { position: HOME_CAM, fov: 40, near: 0.3, far: 1600 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; }}
        onPointerMissed={() => { setHover(null); setPicked(null); }}>
        {mode === 'cutaway'
          ? <CutawayScene missions={missions} selectedId={selectedId} onSelect={onSelect} onStationSelect={onStationSelect}
              hover={hover} setHover={setHover} reduced={reduced} now={now} focus={focus} onFocus={fly} sky={sky} />
          : <TownScene shown={shown} selectedId={selectedId} onSelect={onSelect} setHover={setHover} reduced={reduced}
              focus={focus} sky={sky} general={{ overlay: generalOverlay, onOpen: openChat }} picked={picked} onPick={setPicked} onGuardian={flyGuardian} />}
        <PerfProbe onSample={noop} />
      </Canvas>
      <Inspector hover={hover} selected={hover || keyInspect ? selected : undefined} missions={shown} />
      {mode === 'field' && <RudyGeneralOverlay overlay={generalOverlay} say={say} onOpen={openChat} />}
      <RudyAskWidget missions={missions} onOpen={onSelect} onOpenChange={setAskOpen} openSignal={openSignal} onSay={setSay} />
      {!askOpen && <TownMinimap missions={shown} onFly={flyTo} onPick={setPicked} />}
      {picked && <TownBuildingCard id={picked} missions={shown} onClose={() => setPicked(null)} onSelect={onSelect}
        onFly={() => flyTo(picked)} />}
      {progress && <RudyProgress missions={missions} onOpenMission={onSelect} onClose={() => setProgress(false)} />}
      {forces && <RudyForces onClose={() => setForces(false)} />}
      <div className="pointer-events-none absolute left-3 top-3 rounded-full border border-white/35 bg-[#0b1726]/40 px-4 py-1.5 text-sm font-semibold text-white shadow-lg backdrop-blur-xl">
        RUDY TOWN · {shown.filter((b) => b.status === 'working').length} bots working · {shown.length} in town
      </div>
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
          className="rudy-reveal pointer-events-auto max-h-[calc(100vh-7rem)] w-60 space-y-1 overflow-y-auto rounded-3xl border border-white/30 bg-[#0b1726]/55 p-3 text-sm text-white shadow-2xl backdrop-blur-2xl">
          <button type="button" aria-pressed={progress} onClick={() => { setProgress((v) => !v); setMenuOpen(false); }}
            className={`w-full rounded-xl px-3 py-2 text-left ${progress ? 'bg-[#4cd0a0] text-[#0b1726]' : 'bg-white/10 hover:bg-white/20'}`}>Progress · what is done and what bots can do</button>
          <button type="button" aria-pressed={forces} onClick={() => setForces((v) => !v)}
            className={`w-full rounded-xl px-3 py-2 text-left ${forces ? 'bg-[#ffc94d] text-[#0b1726]' : 'bg-white/10 hover:bg-white/20'}`}>Forces · models and usage</button>
          <p className="px-2 pb-1 pt-2 text-[11px] uppercase tracking-[0.2em] text-white/70">Open</p>
          {/* User 2026-12-14: these open as bubbles over the island, not as separate dashboard pages. */}
          {([['Missions', 'missions'], ['Intelligence', 'intelligence'], ['Settings', 'settings']] as const).map(([label, to]) => (
            <button key={to} type="button" aria-haspopup="dialog" onClick={() => { setMenuOpen(false); openJarvisPanel(to); }}
              className="w-full rounded-xl bg-white/10 px-3 py-2 text-left hover:bg-white/20">{label}</button>
          ))}
          {menuExtra && <><p className="px-2 pb-1 pt-2 text-[11px] uppercase tracking-[0.2em] text-white/70">Jarvis tools</p>{menuExtra}</>}
          {!immersive && <button type="button" aria-pressed={full} onClick={() => setFull((v) => !v)} aria-label={full ? 'Exit full window (Esc)' : 'Open full window'}
            className="w-full rounded-xl bg-white/10 px-3 py-2 text-left hover:bg-white/20">{full ? 'Exit full window' : 'Open full window'}</button>}
        </nav>}
      </div>
    </div>
  );
  return full ? createPortal(view, document.body) : view;
}

export default RudyWorld3D;
