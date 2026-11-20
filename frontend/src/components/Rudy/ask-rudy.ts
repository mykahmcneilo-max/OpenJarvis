import type { RudyMission } from '../../lib/rudy-feed';
import { departmentId, departmentLabel, floorDepartments } from './floor-layout';

// Ask RUDY (D-031): answers questions about the live mission feed locally and instantly, with the
// missions it found so one click opens them. No model call, so it never invents a mission.

export type RudyAnswer = { answer: string; matches: RudyMission[] };
export const askSuggestions = ["What's stuck?", 'What finished?', "What's School doing?", "What's queued?"];
export const ASK_LIMIT = 6;

const aliases: Record<string, string> = {
  hq: 'hq', command: 'hq', headquarters: 'hq',
  school: 'school', homework: 'school', assignments: 'school',
  intel: 'intelligence', intelligence: 'intelligence', research: 'intelligence',
  scouts: 'scouts', scout: 'scouts', pathfinders: 'pathfinders', pathfinder: 'pathfinders',
  study: 'study', 'product study': 'study', finance: 'finance', money: 'finance',
  'app dev': 'appdev', appdev: 'appdev', app: 'appdev', ui: 'appdev', creative: 'creative', design: 'creative',
  media: 'media', reliability: 'reliability', 'red team': 'redteam', 'blue team': 'blueteam',
  'agent ops': 'agentops', agentops: 'agentops',
};

const recent = (a: RudyMission, b: RudyMission) => (b.updated ?? 0) - (a.updated ?? 0);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mentions = (q: string, phrase: string) => new RegExp(`(^|[^a-z])${escape(phrase)}([^a-z]|$)`).test(q);

export function departmentIn(query: string, missions: RudyMission[]): string | null {
  const q = query.toLowerCase();
  const byPhrase = Object.keys(aliases).sort((a, b) => b.length - a.length).find((phrase) => mentions(q, phrase));
  if (byPhrase) return aliases[byPhrase];
  return floorDepartments(missions).find((id) => mentions(q, id) || mentions(q, departmentLabel(id).toLowerCase())) ?? null;
}

export function askRudy(query: string, missions: RudyMission[]): RudyAnswer {
  const q = query.trim().toLowerCase();
  if (!q) return { answer: 'Ask me what is stuck, what finished, what is queued, or about a department or mission.', matches: [] };
  const dept = departmentIn(q, missions);
  const pool = dept ? missions.filter((m) => departmentId(m) === dept) : missions;
  const where = dept ? ` in ${departmentLabel(dept)}` : '';
  const pick = (list: RudyMission[]) => [...list].sort(recent).slice(0, ASK_LIMIT);

  if (/stuck|block|incident|error|fail|broken|problem|wrong/.test(q)) {
    const hits = pool.filter((m) => m.status === 'blocked');
    return {
      answer: hits.length ? `${plural(hits.length, 'mission')} ${hits.length === 1 ? 'is' : 'are'} blocked${where}. Open one to see why it is stuck.` : `Nothing is blocked${where}.`,
      matches: pick(hits),
    };
  }
  if (/done|finish|complete|result|shipped/.test(q)) {
    const hits = pool.filter((m) => m.status === 'done');
    return { answer: hits.length ? `${plural(hits.length, 'mission')} finished${where}. Newest first:` : `Nothing has finished${where} yet.`, matches: pick(hits) };
  }
  if (/queue|next|waiting|pending|backlog/.test(q)) {
    const hits = pool.filter((m) => m.status === 'queued' || m.status === 'waiting');
    return { answer: hits.length ? `${plural(hits.length, 'mission')} waiting to start or waiting on something${where}.` : `Nothing is waiting${where}.`, matches: pick(hits) };
  }
  const exact = missions.filter((m) => q.includes(m.playbook.toLowerCase()) || q.includes(m.id.toLowerCase()));
  if (exact.length) return { answer: `Found ${plural(exact.length, 'mission')} for "${query.trim()}".`, matches: pick(exact) };
  if (dept || /working|doing|busy|now|active|progress|status|going on/.test(q)) {
    const open = pool.filter((m) => m.status !== 'done' && m.status !== 'cancelled');
    const count = (s: string) => open.filter((m) => m.status === s).length;
    const parts = [['working', count('working')], ['in review', count('reviewing')], ['blocked', count('blocked')], ['queued', count('queued') + count('waiting')]]
      .filter(([, n]) => n).map(([label, n]) => `${n} ${label}`);
    return {
      answer: open.length ? `${dept ? departmentLabel(dept) : 'RUDY'} has ${plural(open.length, 'open mission')}: ${parts.join(', ')}.` : `${dept ? departmentLabel(dept) : 'RUDY'} has no open missions right now.`,
      matches: pick(open),
    };
  }
  const words = q.split(/[^a-z0-9_.-]+/).filter((w) => w.length >= 3);
  const hits = missions.filter((m) => {
    const text = `${m.playbook} ${m.worker ?? ''} ${m.id}`.toLowerCase();
    return words.some((w) => text.includes(w));
  });
  return {
    answer: hits.length ? `Found ${plural(hits.length, 'mission')} matching "${query.trim()}".` : `I couldn't find a mission matching "${query.trim()}". Try "what's stuck?" or a department name.`,
    matches: pick(hits),
  };
}
