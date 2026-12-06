import { useMemo } from 'react';
import type { RudyMission } from '../../lib/rudy-feed';
import { departmentId } from './floor-layout';
import { buildCutaway } from './cutaway-layout';
import { buildWorld } from './world-layout';
import { placeStations } from './biome-layout';

// Minimap (D-031): the whole view at a glance; click a room or building to fly the camera there.

const W = 172;
const H = 104;
type At = [number, number, number];

export function RudyMinimap({ mode, missions, now, onFocus }: {
  mode: 'cutaway' | 'field'; missions: RudyMission[]; now: number; onFocus: (at: At) => void;
}) {
  const blockedIn = useMemo(() => {
    const set = new Map<string, number>();
    for (const m of missions) if (m.status === 'blocked') set.set(departmentId(m), (set.get(departmentId(m)) ?? 0) + 1);
    return set;
  }, [missions]);
  const items = useMemo(() => {
    if (mode === 'field') {
      const base = buildWorld(missions).structures;
      const placed = placeStations(base);
      const structures = base.map((s) => ({ ...s, pos: placed.get(s.id) ?? s.pos }));
      const reach = Math.max(12, ...structures.map((s) => Math.hypot(s.pos[0], s.pos[1]))) + 3;
      const scale = (H / 2 - 6) / reach;
      return structures.map((s) => {
        const r = 4 + Math.min(4, s.active * 0.5);
        return {
          id: s.id, label: s.label, at: [s.pos[0], 0, s.pos[1]] as At,
          left: W / 2 + s.pos[0] * scale - r, top: H / 2 + s.pos[1] * scale - r, width: r * 2, height: r * 2, round: true,
          tone: s.id === 'hq' ? 'hq' : s.active ? 'open' : 'idle',
        };
      });
    }
    const { rooms, floors } = buildCutaway(missions, now);
    const span = Math.max(8, ...rooms.map((r) => Math.max(Math.abs(r.x0), Math.abs(r.x1))));
    const sx = (W - 10) / (2 * span);
    const row = (H - 16) / Math.max(1, floors);
    return rooms.map((r) => ({
      id: r.id, label: r.label, at: [(r.x0 + r.x1) / 2, r.y + 1.6, 0] as At,
      left: W / 2 + r.x0 * sx + 0.5, top: 12 + r.floor * row + 1, width: Math.max(3, (r.x1 - r.x0) * sx - 1), height: Math.max(3, row - 2), round: false,
      tone: r.id === 'hq' ? 'hq' : r.open ? 'open' : 'idle',
    }));
  }, [mode, missions, now, blockedIn]);
  const tone: Record<string, string> = {
    blocked: 'bg-[#ff4d5e] border-[#ff8a95]', hq: 'bg-[#ffc94d] border-[#ffe7a3]',
    open: 'bg-[#38e1ff]/70 border-[#9fefff]', idle: 'bg-[#1b3550] border-[#2f5675]',
  };
  return (
    <nav aria-label="RUDY Minimap" role="navigation" aria-live="polite" className="pointer-events-auto absolute bottom-20 right-4 origin-bottom-right scale-[0.8] overflow-hidden rounded-3xl border border-white/35 bg-[#0b1726]/45 shadow-2xl backdrop-blur-xl"
      style={{ width: W, height: H }}>
      {mode === 'cutaway' && <>
        <span aria-hidden="true" className="absolute left-1 right-1 top-[11px] h-px bg-[#38e1ff]/60" />
        <span aria-hidden="true" className="absolute bottom-1 top-[11px] w-px bg-[#38e1ff]/40" style={{ left: W / 2 }} />
      </>}
      {items.map((it) => (
        <button key={it.id} type="button" title={it.label} aria-label={`Fly to ${it.label}`} onClick={() => onFocus(it.at)}
          className={`absolute border ${tone[it.tone]} ${it.round ? 'rounded-full' : 'rounded-[2px]'} hover:ring-1 hover:ring-white focus-visible:ring-2 focus-visible:ring-white`}
          style={{ left: it.left, top: it.top, width: it.width, height: it.height }} />
      ))}
    </nav>
  );
}
