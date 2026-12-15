import { useEffect, useState } from 'react';

export type RudyMission = {
  id: string;
  playbook: string;
  status: string;
  step: number;
  total_steps: number;
  department?: string | null;
  worker?: string | null;
  updated?: number;
  used_tokens?: number;
};

export type RudyMissionDetail = {
  step: number;
  playbook_steps: string[];
  result: { output?: unknown; blocker?: string; source?: string | null; date?: string | null };
  dependencies?: string[] | null;
  approvals_needed?: string[] | null;
  ambiguous?: boolean;
  operator_actions?: ('cancel' | 'retry')[];
  events: { id: number; kind: string; detail: Record<string, unknown> }[];
};

export type RudyDiagnosis = { failed_step: string | null; blocker: string; next: string };

export type RudyReport = {
  teams: { id: string; name: string; member_count: number }[];
  usage: { local_tokens: number | null; premium_calls: number | null; preview_premium_calls: number };
};

export type RudyOrg = { seats: { branch: string; department: string }[] };
export type RudyFeed<T> = { data?: T; unavailable?: boolean };
type Endpoint = 'missions' | 'report' | 'org' | 'intelligence' | `missions/${string}` | `diagnose/${string}`;
export const RUDY_DEFAULT_API_ROOT = 'http://127.0.0.1:8000/v1/rudy';
const LOOPBACK_ROOT = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?(\/[A-Za-z0-9_\-./]*)?$/;

/** Accept only a loopback http(s) URL; anything else (remote host, other scheme, junk) is ignored. */
export function normalizeRudyApiRoot(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\/+$/, '');
  return LOOPBACK_ROOT.test(trimmed) ? trimmed : null;
}

/**
 * Where the RUDY feed lives. Default is the merged Jarvis server (:8000/v1/rudy) since phase 9; the standalone :8765 server is retired.
 * Override with `rudyApiRoot` in the `openjarvis-settings` localStorage entry or VITE_RUDY_API_ROOT,
 * e.g. `http://127.0.0.1:8000/v1/rudy` for the merged Jarvis server. Loopback only.
 */
export function rudyApiRoot(): string {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem('openjarvis-settings');
    const fromSettings = raw ? normalizeRudyApiRoot(JSON.parse(raw)?.rudyApiRoot) : null;
    if (fromSettings) return fromSettings;
  } catch { /* unreadable settings: use the default */ }
  return normalizeRudyApiRoot(import.meta.env?.VITE_RUDY_API_ROOT) ?? RUDY_DEFAULT_API_ROOT;
}

/** True when the RUDY root is the merged Jarvis server (/v1/rudy), which sits behind Jarvis's optional api_key. */
export function isMergedRudyRoot(root: string = rudyApiRoot()): boolean {
  return /\/v1\/rudy$/.test(root);
}

/** Same sources as api.ts getApiKey (kept local so the feed does not pull in the app store). */
function jarvisApiKey(): string {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem('openjarvis-settings');
    const fromSettings = raw ? JSON.parse(raw)?.apiKey : null;
    if (fromSettings) return String(fromSettings);
  } catch { /* unreadable settings: fall through to the build-time key */ }
  return String(import.meta.env?.VITE_JARVIS_API_KEY || import.meta.env?.VITE_OPENJARVIS_API_KEY || '');
}

/**
 * Headers for RUDY calls. The Jarvis Bearer key (settings `apiKey`, or VITE_JARVIS_API_KEY at build time)
 * is added only for the merged server. The standalone :8765 server never sees it, so its CORS rules and
 * requests are unchanged, and with no key set nothing is added at all.
 */
export function rudyHeaders(extra: Record<string, string> = {}, root: string = rudyApiRoot()): Record<string, string> {
  const key = isMergedRudyRoot(root) ? jarvisApiKey() : '';
  return key ? { ...extra, Authorization: `Bearer ${key}` } : { ...extra };
}
const requestOptions = { credentials: 'omit', redirect: 'error', cache: 'no-store' } as const;

/** Keep the previous value when a refetch returned identical data, so memo chains downstream do not rebuild the 3D world every poll. */
export function keepIfEqual<T>(previous: T | undefined, next: T): T {
  if (previous === undefined) return next;
  try {
    return JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
  } catch {
    return next;
  }
}

export async function runMissionAction(
  id: string,
  action: 'cancel' | 'retry',
  resolve: 'done' | 'rerun' | undefined,
  confirm: (message: string) => boolean,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  if (action === 'cancel' && !confirm('Cancel this mission?')) return false;
  const session = await fetcher(`${rudyApiRoot()}/command/operator-token`, {
    ...requestOptions, headers: rudyHeaders(), signal: AbortSignal.timeout(8000),
  });
  if (!session.ok) throw new Error(`Could not get the RUDY operator token (HTTP ${session.status}).`);
  const { token } = await session.json();
  if (typeof token !== 'string' || !token) throw new Error('RUDY returned an invalid operator token.');
  const response = await fetcher(`${rudyApiRoot()}/missions/${encodeURIComponent(id)}/${action}`, {
    ...requestOptions,
    signal: AbortSignal.timeout(8000),
    method: 'POST',
    headers: rudyHeaders({ 'Content-Type': 'application/json', 'X-RUDY-Token': token }),
    body: JSON.stringify(resolve ? { resolve } : {}),
  });
  if (!response.ok) throw new Error(`RUDY rejected the action (HTTP ${response.status}).`);
  return true;
}

export type RudyOrder = {
  id: string; kind: string; lead: string; lead_rank: string | null; lead_name: string | null;
  aspects: { id: string; title: string; owner: string }[]; teams: string[]; gate: string;
};

/** RUDY as the hub: hand an order to the chain of command (POST /api/rudy/request, operator token). */
export async function sendRudyOrder(text: string, fetcher: typeof fetch = fetch): Promise<RudyOrder> {
  const session = await fetcher(`${rudyApiRoot()}/command/operator-token`, { ...requestOptions, headers: rudyHeaders(), signal: AbortSignal.timeout(8000) });
  if (!session.ok) throw new Error(`Could not get the RUDY operator token (HTTP ${session.status}).`);
  const { token } = await session.json();
  if (typeof token !== 'string' || !token) throw new Error('RUDY returned an invalid operator token.');
  const response = await fetcher(`${rudyApiRoot()}/rudy/request`, {
    ...requestOptions, signal: AbortSignal.timeout(15000), method: 'POST',
    headers: rudyHeaders({ 'Content-Type': 'application/json', 'X-RUDY-Token': token }), body: JSON.stringify({ text }),
  });
  if (!response.ok) throw new Error(`RUDY's teams could not take it (HTTP ${response.status}).`);
  return response.json();
}

export type RudyReply = {
  text: string; route: string; model: string | null; usd: number; seconds: number; private: boolean;
  trail: { tier: string; ok: boolean; why: string; model?: string }[];
};

/** Talk to RUDY: local models first, then free cloud, then paid within the daily cap (POST /api/rudy/ask). */
export async function askRudyModel(text: string, history: { role: string; text: string }[] = [], fetcher: typeof fetch = fetch): Promise<RudyReply> {
  const session = await fetcher(`${rudyApiRoot()}/command/operator-token`, { ...requestOptions, headers: rudyHeaders(), signal: AbortSignal.timeout(8000) });
  if (!session.ok) throw new Error(`Could not get the RUDY operator token (HTTP ${session.status}).`);
  const { token } = await session.json();
  if (typeof token !== 'string' || !token) throw new Error('RUDY returned an invalid operator token.');
  const response = await fetcher(`${rudyApiRoot()}/rudy/ask`, {
    ...requestOptions, signal: AbortSignal.timeout(240000), method: 'POST',
    headers: rudyHeaders({ 'Content-Type': 'application/json', 'X-RUDY-Token': token }), body: JSON.stringify({ text, history }),
  });
  if (!response.ok) throw new Error(`RUDY could not answer (HTTP ${response.status}).`);
  return response.json();
}

/** The user approves a RUDY plan at its review gate; its parts start as real missions. */
export async function approveRudyOrder(id: string, fetcher: typeof fetch = fetch): Promise<{ missions: string[] }> {
  const session = await fetcher(`${rudyApiRoot()}/command/operator-token`, { ...requestOptions, headers: rudyHeaders(), signal: AbortSignal.timeout(8000) });
  if (!session.ok) throw new Error(`Could not get the RUDY operator token (HTTP ${session.status}).`);
  const { token } = await session.json();
  const response = await fetcher(`${rudyApiRoot()}/rudy/request/${encodeURIComponent(id)}/approve`, {
    ...requestOptions, signal: AbortSignal.timeout(15000), method: 'POST',
    headers: rudyHeaders({ 'Content-Type': 'application/json', 'X-RUDY-Token': token }), body: '{}',
  });
  if (!response.ok) throw new Error(`RUDY could not start the plan (HTTP ${response.status}).`);
  return response.json();
}

/** `general.useJarvis` (settings, default off): when on, General's orders go to the Jarvis agent instead of RUDY's plan pipeline. */
export function generalUsesJarvis(): boolean {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem('openjarvis-settings');
    return raw ? JSON.parse(raw)?.general?.useJarvis === true : false;
  } catch {
    return false;
  }
}

export type JarvisGeneralReply = {
  id: string;
  /** pending = waiting in the ApprovalBell; auto/approved = ran; denied = the user said no. */
  gate: 'auto' | 'pending' | 'approved' | 'denied' | string;
  answer?: string | null;
  approval_id?: string;
};

async function operatorToken(fetcher: typeof fetch): Promise<string> {
  const session = await fetcher(`${rudyApiRoot()}/command/operator-token`, { ...requestOptions, headers: rudyHeaders(), signal: AbortSignal.timeout(8000) });
  if (!session.ok) throw new Error(`Could not get the RUDY operator token (HTTP ${session.status}).`);
  const { token } = await session.json();
  if (typeof token !== 'string' || !token) throw new Error('RUDY returned an invalid operator token.');
  return token;
}

/** General hands an order to the Jarvis agent (POST /rudy/general). Returns a mission id; outbound orders come back `pending`. */
export async function sendJarvisGeneral(text: string, fetcher: typeof fetch = fetch): Promise<JarvisGeneralReply> {
  const token = await operatorToken(fetcher);
  const response = await fetcher(`${rudyApiRoot()}/rudy/general`, {
    ...requestOptions, signal: AbortSignal.timeout(120000), method: 'POST',
    headers: rudyHeaders({ 'Content-Type': 'application/json', 'X-RUDY-Token': token }), body: JSON.stringify({ text }),
  });
  if (!response.ok) throw new Error(`Jarvis could not take the order (HTTP ${response.status}).`);
  return response.json();
}

/** Run a waiting order once its ApprovalBell action was approved (still `pending` until then). */
export async function continueJarvisGeneral(id: string, fetcher: typeof fetch = fetch): Promise<JarvisGeneralReply> {
  const token = await operatorToken(fetcher);
  const response = await fetcher(`${rudyApiRoot()}/rudy/general/${encodeURIComponent(id)}/continue`, {
    ...requestOptions, signal: AbortSignal.timeout(120000), method: 'POST',
    headers: rudyHeaders({ 'Content-Type': 'application/json', 'X-RUDY-Token': token }), body: '{}',
  });
  if (!response.ok) throw new Error(`Jarvis could not continue the order (HTTP ${response.status}).`);
  return response.json();
}

/** Poll `continue` until the user decides in the ApprovalBell (or attempts run out, leaving it `pending`). */
export async function awaitJarvisGeneral(
  id: string, fetcher: typeof fetch = fetch, opts: { intervalMs?: number; attempts?: number } = {},
): Promise<JarvisGeneralReply> {
  const { intervalMs = 4000, attempts = 60 } = opts;
  let last: JarvisGeneralReply = { id, gate: 'pending' };
  for (let i = 0; i < attempts; i += 1) {
    last = await continueJarvisGeneral(id, fetcher);
    if (last.gate !== 'pending') return last;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return last;
}

export function useRudyFeed<T>(endpoint: Endpoint | null, interval: number | null = 10000): RudyFeed<T> {
  const [snapshot, setSnapshot] = useState<{ endpoint: Endpoint; feed: RudyFeed<T> }>();
  useEffect(() => {
    if (!endpoint) return;
    let active = true;
    let pending: AbortController | undefined;
    const publish = (update: (previous: RudyFeed<T>) => RudyFeed<T>) => {
      if (!active) return;
      setSnapshot((previous) => ({
        endpoint,
        feed: update(previous?.endpoint === endpoint ? previous.feed : {}),
      }));
    };

    async function refresh() {
      const request = new AbortController();
      pending = request;
      const timeout = window.setTimeout(() => request.abort(), 8000);
      try {
        const response = await fetch(`${rudyApiRoot()}/${endpoint}`, {
          ...requestOptions,
          headers: rudyHeaders(),
          signal: request.signal,
        });
        if (endpoint === 'org' && response.status === 404) {
          publish(() => ({}));
          return;
        }
        if (!response.ok) throw new Error(`RUDY HTTP ${response.status}`);
        const data: T = await response.json();
        publish((previous) => ({ data: keepIfEqual(previous.data, data) }));
      } catch {
        publish((previous) => ({ ...previous, unavailable: true }));
      } finally {
        window.clearTimeout(timeout);
        pending = undefined;
      }
    }

    void refresh();
    const timer = interval === null ? undefined : window.setInterval(() => {
      if (!pending) void refresh();
    }, interval);
    return () => {
      active = false;
      window.clearInterval(timer);
      pending?.abort();
    };
  }, [endpoint, interval]);
  return snapshot?.endpoint === endpoint ? snapshot.feed : {};
}
