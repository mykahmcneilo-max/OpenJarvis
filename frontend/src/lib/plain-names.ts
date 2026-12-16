/**
 * Plain words for everything RUDY shows people. User 2026-12-15: "why is their things like .next_ i dont neeed
 * that this need to be extremely user friendly". Nothing on screen should show a code name, an id or raw JSON.
 */

/** What a job does, in a few everyday words. */
const JOBS: Record<string, { doing: string; done: string }> = {
  'calendar.next_events': { doing: 'Checking your calendar', done: 'Checked your calendar' },
  'reliability.jarvis_health': { doing: 'Checking Jarvis is healthy', done: 'Checked Jarvis is healthy' },
  'school.report_freshness': { doing: 'Checking your school report is up to date', done: 'Checked your school report' },
  'school.assignments_due': { doing: 'Finding homework that is due', done: 'Found homework that is due' },
  'fixture.blocked_demo': { doing: 'Running a practice drill', done: 'Ran a practice drill' },
  'local.task': { doing: 'Working on a task', done: 'Finished a task' },
  cartographer: { doing: 'Mapping new sources', done: 'Mapped new sources' },
  'tiktok.check_saves': { doing: 'Checking your TikTok saves', done: 'Checked your TikTok saves' },
};

function guess(playbook: string) {
  const words = playbook.split('.').pop()!.replace(/[_-]+/g, ' ').trim();
  const nice = words ? words[0].toUpperCase() + words.slice(1) : 'A task';
  return { doing: `Working on: ${nice.toLowerCase()}`, done: `Finished: ${nice.toLowerCase()}` };
}

/** "Checking your calendar" (or "Checked your calendar" once it is done). */
export function jobName(playbook: string, finished = false): string {
  const j = JOBS[playbook] ?? guess(playbook || 'task');
  return finished ? j.done : j.doing;
}

const BOT_KINDS: Record<string, string> = {
  'ops-runner': 'Runner', school: 'School bot', rel: 'Safety bot', 'red-teamer': 'Red team bot',
  'design-critic': 'Design critic', 'trend-scout': 'Trend scout', 'tool-evaluator': 'Tool tester',
  '3d-artist': '3D artist', 'privacy-officer': 'Privacy officer', 'product-analyst': 'Product analyst',
  'screenshot-clerk': 'Screenshot clerk', 'tiktok-scout': 'TikTok scout',
};

/** "ops-runner-03" -> "Runner 3", "school-1 (assignments)" -> "School bot 1". */
export function botName(worker?: string | null): string {
  if (!worker) return 'A bot';
  const base = worker.replace(/\s*\(.*\)\s*$/, '').trim();
  const m = base.match(/^(.*?)[\s-]*0*(\d+)$/);
  const kind = m ? m[1] : base;
  const label = BOT_KINDS[kind] ?? (kind.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase()));
  return m ? `${label} ${Number(m[2])}` : label;
}

/** One short word for a status. */
export function statusWord(status: string): string {
  return ({
    working: 'Working', queued: 'Up next', reviewing: 'Being checked', waiting: 'Waiting', blocked: 'Stuck',
    done: 'Done', cancelled: 'Stopped',
  } as Record<string, string>)[status] ?? 'Waiting';
}

/** "just now", "5 min ago", "2 h ago", "3 days ago". */
export function ago(unixSeconds: number | undefined, now = Date.now()): string {
  if (typeof unixSeconds !== 'number' || !Number.isFinite(unixSeconds)) return '';
  const min = Math.max(0, Math.round((now / 1000 - unixSeconds) / 60));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

/** A job's result as a sentence or a short list, never raw JSON. */
export function plainResult(playbook: string, output: unknown): string {
  if (output == null) return '';
  if (playbook === 'reliability.jarvis_health') {
    return output === 200 || output === '200' || output === true ? 'Jarvis is up and answering.' : 'Jarvis did not answer properly.';
  }
  if (Array.isArray(output)) {
    if (!output.length) return playbook.startsWith('calendar') ? 'Nothing coming up on your calendar.' : 'Nothing found.';
    return output.slice(0, 6).map((item) => `• ${plainItem(item)}`).join('\n') + (output.length > 6 ? `\n…and ${output.length - 6} more` : '');
  }
  if (typeof output === 'string') {
    const file = output.match(/[\\/]([^\\/]+)\.md$/);
    if (file) return `Wrote a note: ${file[1]}`;
    return output;
  }
  if (typeof output === 'number' || typeof output === 'boolean') return String(output);
  const o = output as Record<string, unknown>;
  for (const k of ['answer', 'summary', 'text', 'message', 'result']) if (typeof o[k] === 'string') return o[k] as string;
  return Object.entries(o).slice(0, 6).map(([k, v]) => `• ${k.replace(/[_-]+/g, ' ')}: ${plainItem(v)}`).join('\n');
}

function plainItem(v: unknown): string {
  if (v == null) return '';
  if (typeof v !== 'object') return String(v);
  const o = v as Record<string, unknown>;
  const title = o.title ?? o.name ?? o.summary ?? o.text;
  const when = typeof o.start === 'string' ? ` (${new Date(o.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })})` : '';
  return title ? `${title}${when}` : Object.values(o).filter((x) => typeof x === 'string').slice(0, 2).join(' · ');
}

/** Why a job is stuck, without the "Blocker:" prefix or timestamps. */
export function plainBlocker(text: string): string {
  return text.replace(/^Blocker:\s*/i, '').replace(/:\s*Checked\s+\S+$/i, '').replace(/heartbeat stale/i, 'has not updated lately')
    .replace(/^./, (c) => c.toUpperCase());
}
