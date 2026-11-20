import type { RudyMission } from '../../lib/rudy-feed';
import { departmentId } from './floor-layout';
import type { Force } from './forces';
import type { Structure, Vec2 } from './world-layout';

// AI visibility (prompt v3): every model and tool RUDY runs on is an allied embassy or power plant
// on the island's edge, with supply lines to the stations whose workers use it. Line width follows
// real token usage from /api/report; unreported usage draws the thinnest line. Pure data, tested.

export type EmbassyKind = 'claude' | 'codex' | 'local' | 'premium' | 'script';
export type Embassy = { id: string; label: string; engine: string; kind: EmbassyKind; pos: Vec2; tokens: number | null; units: number };
export type SupplyLine = { id: string; from: string; to: string; fromPos: Vec2; toPos: Vec2; width: number };

export const EMBASSY_RADIUS = 45; // island edge at WorldBox scale

export function embassyKind(id: string): EmbassyKind {
  if (id === 'claude' || id === 'codex' || id === 'script') return id;
  return id.startsWith('premium:') ? 'premium' : 'local';
}

/** Line width: 0.03 when usage is unreported or zero, growing with log10(tokens), capped at 0.14. */
export const lineWidth = (tokens: number | null) =>
  !tokens || tokens <= 0 ? 0.03 : Math.min(0.14, 0.03 + 0.016 * Math.log10(1 + tokens));

export function layoutEmbassies(forces: Force[], missions: RudyMission[], structures: Structure[]) {
  // Fan the embassies across the far (-z) edge so the default camera sees them behind HQ, evenly spaced.
  const n = forces.length;
  const embassies: Embassy[] = forces.map((f, i) => {
    const a = Math.PI * (1.18 + (n === 1 ? 0.32 : (0.64 * i) / (n - 1)));
    return { id: f.id, label: f.label, engine: f.engine, kind: embassyKind(f.id), tokens: f.tokens,
      units: f.units.length, pos: [Math.cos(a) * EMBASSY_RADIUS, Math.sin(a) * EMBASSY_RADIUS] };
  });
  const station = new Map(structures.map((s) => [s.id, s]));
  const lines: SupplyLine[] = [];
  forces.forEach((f, i) => {
    const workers = new Set(f.units.map((u) => u.name));
    const used = new Set(missions.filter((m) => m.worker && workers.has(m.worker)).map((m) => departmentId(m)));
    for (const dep of used) {
      const s = station.get(dep);
      if (!s) continue;
      lines.push({ id: `${f.id}->${dep}`, from: f.id, to: dep, fromPos: embassies[i].pos, toPos: s.pos, width: lineWidth(f.tokens) });
    }
  });
  return { embassies, lines };
}
