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
const apiRoot = 'http://127.0.0.1:8765/api';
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
  const session = await fetcher(`${apiRoot}/command/operator-token`, {
    ...requestOptions, signal: AbortSignal.timeout(8000),
  });
  if (!session.ok) throw new Error(`Could not get the RUDY operator token (HTTP ${session.status}).`);
  const { token } = await session.json();
  if (typeof token !== 'string' || !token) throw new Error('RUDY returned an invalid operator token.');
  const response = await fetcher(`${apiRoot}/missions/${encodeURIComponent(id)}/${action}`, {
    ...requestOptions,
    signal: AbortSignal.timeout(8000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RUDY-Token': token },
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
  const session = await fetcher(`${apiRoot}/command/operator-token`, { ...requestOptions, signal: AbortSignal.timeout(8000) });
  if (!session.ok) throw new Error(`Could not get the RUDY operator token (HTTP ${session.status}).`);
  const { token } = await session.json();
  if (typeof token !== 'string' || !token) throw new Error('RUDY returned an invalid operator token.');
  const response = await fetcher(`${apiRoot}/rudy/request`, {
    ...requestOptions, signal: AbortSignal.timeout(15000), method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RUDY-Token': token }, body: JSON.stringify({ text }),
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
  const session = await fetcher(`${apiRoot}/command/operator-token`, { ...requestOptions, signal: AbortSignal.timeout(8000) });
  if (!session.ok) throw new Error(`Could not get the RUDY operator token (HTTP ${session.status}).`);
  const { token } = await session.json();
  if (typeof token !== 'string' || !token) throw new Error('RUDY returned an invalid operator token.');
  const response = await fetcher(`${apiRoot}/rudy/ask`, {
    ...requestOptions, signal: AbortSignal.timeout(240000), method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RUDY-Token': token }, body: JSON.stringify({ text, history }),
  });
  if (!response.ok) throw new Error(`RUDY could not answer (HTTP ${response.status}).`);
  return response.json();
}

/** The user approves a RUDY plan at its review gate; its parts start as real missions. */
export async function approveRudyOrder(id: string, fetcher: typeof fetch = fetch): Promise<{ missions: string[] }> {
  const session = await fetcher(`${apiRoot}/command/operator-token`, { ...requestOptions, signal: AbortSignal.timeout(8000) });
  if (!session.ok) throw new Error(`Could not get the RUDY operator token (HTTP ${session.status}).`);
  const { token } = await session.json();
  const response = await fetcher(`${apiRoot}/rudy/request/${encodeURIComponent(id)}/approve`, {
    ...requestOptions, signal: AbortSignal.timeout(15000), method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-RUDY-Token': token }, body: '{}',
  });
  if (!response.ok) throw new Error(`RUDY could not start the plan (HTTP ${response.status}).`);
  return response.json();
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
        const response = await fetch(`${apiRoot}/${endpoint}`, {
          ...requestOptions,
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
