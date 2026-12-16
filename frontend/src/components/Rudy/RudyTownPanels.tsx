// DOM side of RUDY Town: the glass card for a clicked building and the town minimap.

import { useEffect, useMemo, useState } from 'react';
import type { RudyMission } from '../../lib/rudy-feed';
import { departmentLabel } from './floor-layout';
import { statusColor } from './world-layout';
import { inside } from './RudyTown';
import { BUILDINGS, BUILDING_IDS, ROAD, lots, stationOf, type BuildingId } from './town-plan';

type At = [number, number, number];

const STATUS_WORDS: Record<string, string> = {
  queued: 'briefing at HQ', working: 'working', reviewing: 'being reviewed', waiting: 'waiting',
  blocked: 'waiting (stuck)', done: 'finished', cancelled: 'stood down',
};

export function TownBuildingCard({ id, missions, onClose, onSelect, onFly, onOpenList }: {
  id: BuildingId; missions: RudyMission[]; onClose: () => void; onSelect: (id: string) => void;
  onFly: () => void; onOpenList?: (department: string) => void;
}) {
  const spec = BUILDINGS[id];
  const here = useMemo(() => missions.filter((m) => stationOf(m) === id), [missions, id]);
  const [inNow, setInNow] = useState(inside.get(id) ?? 0);
  useEffect(() => {
    const t = window.setInterval(() => setInNow(inside.get(id) ?? 0), 700);
    return () => window.clearInterval(t);
  }, [id]);
  return (
    <aside aria-label={`${spec.name} details`} className="rudy-reveal pointer-events-auto absolute right-3 top-24 z-20 w-[22rem] max-w-[calc(100%-1.5rem)] overflow-hidden rounded-3xl border border-white/30 bg-[#0b1726]/60 text-white shadow-2xl backdrop-blur-2xl">
      <div className="h-1.5" style={{ background: spec.accent }} />
      <div className="max-h-[70vh] overflow-y-auto p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em]" style={{ color: spec.accent }}>{spec.job}</p>
            <h2 className="text-lg font-semibold">{spec.name}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close building" className="rounded-full bg-white/15 px-2.5 py-1 text-sm hover:bg-white/25">✕</button>
        </div>
        <p className="mt-1 text-sm text-white/80">{spec.blurb}</p>
        {spec.departments.length > 0 && <p className="mt-2 text-xs text-white/60">Teams: {spec.departments.map(departmentLabel).join(' · ')}</p>}
        <div className="mt-3 flex gap-2 text-sm">
          <span className="rounded-full bg-white/10 px-3 py-1">{here.length} bot{here.length === 1 ? '' : 's'} assigned</span>
          <span className="rounded-full px-3 py-1" style={{ background: inNow ? `${spec.accent}33` : 'rgba(255,255,255,0.08)' }}>{inNow} inside now</span>
        </div>
        <ul className="mt-3 space-y-1">
          {here.slice(0, 12).map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onSelect(m.id)} className="flex w-full items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-left text-sm hover:bg-white/15">
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: statusColor(m.status) }} />
                <span className="min-w-0 flex-1 truncate">{m.playbook}</span>
                <span className="shrink-0 text-xs text-white/60">{STATUS_WORDS[m.status] ?? m.status}</span>
              </button>
            </li>
          ))}
          {!here.length && <li className="rounded-xl bg-white/5 px-3 py-2 text-sm text-white/60">No bots here right now.</li>}
          {here.length > 12 && <li className="px-3 text-xs text-white/60">and {here.length - 12} more</li>}
        </ul>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={onFly} className="flex-1 rounded-xl bg-white/15 px-3 py-2 text-sm hover:bg-white/25">Zoom in</button>
          {onOpenList && spec.departments.length > 0 && (
            <button type="button" onClick={() => onOpenList(spec.departments[0])} className="flex-1 rounded-xl bg-white/15 px-3 py-2 text-sm hover:bg-white/25">Mission list</button>
          )}
        </div>
      </div>
    </aside>
  );
}

const SIZE = 132;

export function TownMinimap({ missions, onFocus, onPick }: { missions: RudyMission[]; onFocus: (at: At) => void; onPick: (id: BuildingId) => void }) {
  const lotList = useMemo(() => lots(), []);
  const busy = useMemo(() => {
    const c = new Map<BuildingId, number>();
    for (const m of missions) if (m.status === 'working') { const b = stationOf(m); c.set(b, (c.get(b) ?? 0) + 1); }
    return c;
  }, [missions]);
  const k = (SIZE / 2 - 8) / 58;
  const xy = (x: number, z: number) => [SIZE / 2 + x * k, SIZE / 2 + z * k] as const;
  return (
    <nav aria-label="Town map" className="pointer-events-auto absolute bottom-20 right-4 overflow-hidden rounded-full border border-white/35 bg-[#0b1726]/45 shadow-2xl backdrop-blur-xl" style={{ width: SIZE, height: SIZE }}>
      <svg width={SIZE} height={SIZE} aria-hidden className="absolute inset-0">
        <circle cx={SIZE / 2} cy={SIZE / 2} r={ROAD.ring * k} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth={ROAD.width * k} />
        <circle cx={SIZE / 2} cy={SIZE / 2} r={ROAD.plaza * k} fill="rgba(255,255,255,0.12)" />
      </svg>
      {BUILDING_IDS.map((id) => {
        const lot = lotList.find((l) => l.id === id)!;
        const [x, y] = xy(lot.pos[0], lot.pos[1]);
        const r = id === 'hq' ? 8 : 6 + Math.min(3, busy.get(id) ?? 0);
        return (
          <button key={id} type="button" title={BUILDINGS[id].name} aria-label={`Go to ${BUILDINGS[id].name}`}
            onClick={() => { onFocus([lot.pos[0], 0, lot.pos[1]]); onPick(id); }}
            className="absolute rounded-full border border-white/70 hover:ring-2 hover:ring-white focus-visible:ring-2 focus-visible:ring-white"
            style={{ left: x - r, top: y - r, width: r * 2, height: r * 2, background: BUILDINGS[id].accent, opacity: busy.get(id) || id === 'hq' ? 1 : 0.6 }} />
        );
      })}
    </nav>
  );
}
