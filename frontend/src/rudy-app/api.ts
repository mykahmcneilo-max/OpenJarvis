// Talks to the local RUDY server (same origin). Mutations carry the per-session token the server
// writes into the page.
const token = () => document.querySelector<HTMLMetaElement>('meta[name="rudy-token"]')?.content ?? '';

export type Mode = 'auto' | 'chat' | 'code' | 'research';
export type Msg = { role: 'user' | 'assistant'; text: string; model?: string; where?: string; why?: string; secs?: number; tps?: number | null; error?: boolean; file?: string };
export type Attachment = { name: string; path: string; text: string };
export type Pc = {
  cpu_threads: number; cpu_load?: number; ollama: boolean;
  gpu: { name: string; mem_used_gb: number; mem_total_gb: number; util: number } | null;
  ram: { used_gb: number; total_gb: number } | null;
  drives?: { drive: string; free_gb: number; total_gb: number }[];
  models: { name: string; gb: number }[]; loaded: { name: string; vram_gb: number }[];
  settings: { cloud_fallback: boolean; max_power: boolean };
};
export type Score = { score: number; median_s: number; answered?: string; tested_at?: number };
export type Catalog = { local: { name: string; gb: number }[]; claude: boolean; cloud: string[]; scores?: Record<string, Score> };
export type Mission = { id: string; playbook: string; status: string; step: number; total_steps: number; department?: string | null; worker?: string | null; updated?: number };
export type PhoneMsg = { role: string; text: string; at: string; model?: string | null; photo: boolean; delivered?: string | null };
export type Phone = { ready: boolean; replies_blocked: boolean; blocked_reason: string | null; pieces: Record<string, boolean>; last_text_in: string | null; messages: PhoneMsg[] };
export type FileHit = { path: string; name: string; folder: string; kb: number; modified: number; readable: boolean };

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

async function postJson(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  const r = await fetch(path, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'X-RUDY-Token': token() },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    let why = `HTTP ${r.status}`;
    try { why = ((await r.json()) as { detail?: string; error?: string }).detail ?? why; } catch { /* keep status */ }
    throw new Error(why);
  }
  return r;
}

export const api = {
  pc: () => getJson<Pc>('/api/pc'),
  models: () => getJson<Catalog>('/api/models'),
  files: (q: string) => getJson<{ roots: string[]; files: FileHit[] }>(`/api/files?q=${encodeURIComponent(q)}`),
  readFile: async (path: string) => (await postJson('/api/files/read', { path })).json() as Promise<Attachment>,
  missions: () => getJson<Mission[]>('/api/missions'),
  mission: (id: string) => getJson<{ result?: { blocker?: string; output?: unknown } | null; playbook_steps?: string[] }>(`/api/missions/${id}`),
  missionAction: async (id: string, action: 'retry' | 'cancel') => (await postJson(`/api/missions/${id}/${action}`, {})).json(),
  phone: () => getJson<Phone>('/api/phone'),
  warm: async (model: string, mode: Mode) => (await postJson('/api/warm', { model, mode })).json(),
  settings: async (s: Partial<Pc['settings']>) => (await postJson('/api/assistant/settings', s)).json(),
};

export type ChatEvent =
  | { type: 'meta'; model: string; mode: string; why: string; where: string }
  | { type: 'token'; text: string }
  | { type: 'thinking' }
  | { type: 'done'; seconds: number; tokens?: number; tps?: number | null }
  | { type: 'error'; text: string };

/** Stream one answer; calls onEvent for every server event. */
export async function streamChat(
  history: Msg[], mode: Mode, model: string, attachment: Attachment | null,
  onEvent: (e: ChatEvent) => void, signal: AbortSignal,
) {
  const r = await postJson('/api/chat', {
    history: history.map(({ role, text }) => ({ role, text })), mode, model, attachment,
  }, signal);
  const reader = r.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onEvent(JSON.parse(line) as ChatEvent);
    }
  }
}
