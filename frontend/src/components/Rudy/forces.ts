// Allied forces (D-031): every model and tool RUDY runs on, grouped by engine, with real usage
// from /api/report. Missing numbers stay "unreported"; nothing is estimated.

export type ForceMember = {
  name: string;
  kind: string;
  model: string | null;
  schedule?: string;
  missions?: unknown[];
  usage?: { local_tokens: number | null; premium_calls: number | null; limit_pct_used: { five_hour: number | null; weekly: number | null; checked_at?: number | null; resets_at?: number | null; weekly_resets_at?: number | null } | null };
};
export type ForceTeam = { id: string; name: string; members: ForceMember[] };
export type Force = {
  id: string; label: string; engine: string; units: { name: string; team: string; missions: number }[];
  tokens: number | null; premiumCalls: number | null; fiveHour: number | null; weekly: number | null;
  /** When the limit reading was taken (epoch seconds) and when the weekly window resets. */
  checkedAt?: number | null; weeklyResetsAt?: number | null;
};

/** Readings older than this are shown as stale instead of live (the check-in samples every 20 min). */
export const STALE_AFTER_S = 75 * 60;

/** "as of 12 min ago" / "stale · measured 3 d ago" / "never measured". */
export function readingAge(checkedAt: number | null | undefined, now = Date.now() / 1000): { text: string; stale: boolean } {
  if (typeof checkedAt !== 'number') return { text: 'never measured', stale: true };
  const s = Math.max(0, now - checkedAt);
  const age = s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
  const stale = s > STALE_AFTER_S;
  return { text: stale ? `stale · measured ${age}` : `as of ${age}`, stale };
}

const engineOf = (m: ForceMember) => {
  if (m.kind === 'claude') return { id: 'claude', label: 'Claude', engine: 'Anthropic · subscription' };
  if (m.kind === 'codex') return { id: 'codex', label: 'Codex', engine: 'OpenAI · subscription' };
  if (m.kind === 'premium') return { id: `premium:${m.model ?? 'openrouter'}`, label: m.model ?? 'OpenRouter', engine: 'OpenRouter · capped' };
  if (m.kind === 'script') return { id: 'script', label: 'Scripts', engine: 'Deterministic · $0' };
  return { id: `local:${m.model ?? 'unassigned'}`, label: m.model ?? 'Local (unassigned)', engine: 'Ollama · RTX 5070 Ti · $0' };
};

const add = (a: number | null, b: number | null | undefined) => (typeof b === 'number' ? (a ?? 0) + b : a);
const max = (a: number | null, b: number | null | undefined) => (typeof b === 'number' ? Math.max(a ?? 0, b) : a);

export function buildForces(teams: ForceTeam[]): Force[] {
  const forces = new Map<string, Force>();
  for (const team of teams) {
    for (const m of team.members) {
      const e = engineOf(m);
      const f = forces.get(e.id) ?? { ...e, units: [], tokens: null, premiumCalls: null, fiveHour: null, weekly: null };
      f.units.push({ name: m.name, team: team.name, missions: Array.isArray(m.missions) ? m.missions.length : 0 });
      f.tokens = add(f.tokens, m.usage?.local_tokens);
      f.premiumCalls = add(f.premiumCalls, m.usage?.premium_calls);
      f.fiveHour = max(f.fiveHour, m.usage?.limit_pct_used?.five_hour);
      f.weekly = max(f.weekly, m.usage?.limit_pct_used?.weekly);
      f.checkedAt = max(f.checkedAt ?? null, m.usage?.limit_pct_used?.checked_at);
      f.weeklyResetsAt = max(f.weeklyResetsAt ?? null, m.usage?.limit_pct_used?.weekly_resets_at);
      forces.set(e.id, f);
    }
  }
  const rank = (f: Force) => (f.id === 'claude' ? 0 : f.id === 'codex' ? 1 : f.id.startsWith('premium') ? 2 : f.id.startsWith('local') ? 3 : 4);
  return [...forces.values()].sort((a, b) => rank(a) - rank(b) || (b.tokens ?? 0) - (a.tokens ?? 0));
}
