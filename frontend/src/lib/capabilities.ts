// What each bot can do, in plain words, from the /api/report team roster. Nothing is guessed:
// a missing model stays "Not reported".

export type CapMember = { name: string; kind: string; model?: string | null; schedule?: string; missions?: unknown[]; duty?: { status?: string } | null };
export type CapTeam = { id: string; name: string; members: CapMember[] };
export type Capability = { name: string; team: string; teamId: string; model: string; tools: string; status: string; busy: number };

const TOOLS: Record<string, string> = {
  claude: 'Reasoning, code and file edits (Claude)',
  codex: 'Code and test runs (Codex)',
  premium: 'Strong remote model, daily spend cap',
  script: 'Fixed script, no model, free',
  local: 'Runs on this PC, free',
};

export function capabilitiesFor(teams: CapTeam[]): Capability[] {
  return teams.flatMap((t) => t.members.map((m) => {
    const busy = Array.isArray(m.missions) ? m.missions.length : 0;
    const off = m.duty?.status === 'off';
    return {
      name: m.name, team: t.name, teamId: t.id,
      model: m.kind === 'script' ? 'No model' : (m.model || 'Not reported'),
      tools: TOOLS[m.kind] ?? 'Not reported',
      status: off ? 'Off duty' : busy ? `Busy · ${busy} job${busy === 1 ? '' : 's'}` : 'Ready',
      busy,
    };
  }));
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');
/** Capabilities for one division, matched by team id or name against the mission department. */
export const capabilitiesForDivision = (all: Capability[], id: string): Capability[] =>
  all.filter((c) => norm(c.teamId) === norm(id) || norm(c.team) === norm(id));
