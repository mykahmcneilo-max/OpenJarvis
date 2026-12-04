import { useEffect, useState } from 'react';

const STAGES = [
  ['inspire', 'Inspire'],
  ['build', 'Build'],
  ['critique', 'Critique'],
  ['test', 'Test'],
  ['review', 'Review'],
  ['attack', 'Attack'],
] as const;

const TICKET_FLOW = [
  ['backlog', 'Backlog'],
  ['todo', 'To do'],
  ['doing', 'Doing'],
  ['review', 'Review'],
  ['build', 'Build'],
  ['done', 'Done'],
] as const;

type Activity = { at: string; who: string; text: string };
type Stage = {
  stage: (typeof STAGES)[number][0];
  team: string;
  bots: number;
  active_1h: number;
  last: Activity[];
};

export type StudioData = {
  updated: string;
  release: {
    current: string;
    released_at: string;
    next_train: string | null;
    history: { version: string; at: string; commit: string; changes: number }[];
  };
  pipeline: Stage[];
  tickets: Record<(typeof TICKET_FLOW)[number][0], number>;
  feed: (Activity & { team: string })[];
};

type StudioFeed = {
  status: 'loading' | 'live' | 'offline' | 'not-live';
  data?: StudioData;
};

export function startStudioPolling(update: (feed: StudioFeed) => void) {
  let active = true;
  let data: StudioData | undefined;
  let pending: AbortController | undefined;

  async function refresh() {
    const request = new AbortController();
    pending = request;
    const timeout = setTimeout(() => request.abort(), 8000);
    try {
      const response = await fetch('http://127.0.0.1:8765/api/studio', {
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        signal: request.signal,
      });
      if (!active) return;
      if (response.status === 404) {
        update({ status: 'not-live', data });
        return;
      }
      if (!response.ok) throw new Error(`RUDY HTTP ${response.status}`);
      const snapshot: StudioData = await response.json();
      if (!active) return;
      data = snapshot;
      update({ status: 'live', data });
    } catch {
      if (active) update({ status: 'offline', data });
    } finally {
      clearTimeout(timeout);
      pending = undefined;
    }
  }

  void refresh();
  const timer = setInterval(() => {
    if (!pending) void refresh();
  }, 10000);
  return () => {
    active = false;
    clearInterval(timer);
    pending?.abort();
  };
}

const panelBorder = 'rounded-xl border border-[var(--color-border)]';
const panel = `${panelBorder} bg-[var(--color-bg-secondary)]`;
const muted = 'text-[var(--color-text-secondary)]';
const dateTime = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

function newestActivity<T extends Activity>(items: T[], limit: number) {
  return [...items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, limit);
}

function StudioTime({ at, className }: { at: string; className?: string }) {
  const timestamp = Date.parse(at);
  if (!Number.isFinite(timestamp)) return null;
  return <time dateTime={at} className={className}>{dateTime.format(timestamp)}</time>;
}

function ReleaseCountdown({ nextTrain }: { nextTrain: string | null }) {
  const target = nextTrain ? Date.parse(nextTrain) : NaN;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!Number.isFinite(target)) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [target]);

  if (!Number.isFinite(target)) return <span>No release train scheduled</span>;
  const remaining = Math.max(0, Math.ceil((target - now) / 1000));
  const days = Math.floor(remaining / 86400);
  const hours = Math.floor(remaining / 3600) % 24;
  const minutes = Math.floor(remaining / 60) % 60;
  const seconds = remaining % 60;

  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span>Next release train</span>
      <time
        role="timer"
        dateTime={nextTrain ?? undefined}
        title={dateTime.format(target)}
        className="font-mono font-semibold tabular-nums text-[var(--color-accent-text)]"
      >
        {remaining === 0 ? 'Due now'
          : `${days ? `${days}d ` : ''}${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`}
      </time>
    </div>
  );
}

function StageCard({ label, stage, embedded, loading }: { label: string; stage?: Stage; embedded: boolean; loading: boolean }) {
  const active = (stage?.active_1h ?? 0) > 0;
  const Heading = embedded ? 'h4' : 'h3';
  return (
    <li className={`${panel} flex min-w-0 flex-col p-3.5`}>
      <div className="flex items-center justify-between gap-2">
        <Heading className="text-lg font-semibold tracking-tight">{label}</Heading>
        {stage && (
          <span
            aria-hidden="true"
            className={`size-2 shrink-0 rounded-full ${active
              ? 'bg-[var(--color-success)] motion-safe:animate-pulse'
              : 'bg-[var(--color-text-tertiary)]'}`}
          />
        )}
      </div>
      {stage ? (
        <>
          <p className="mt-0.5 text-sm font-medium [overflow-wrap:anywhere]">{stage.team}</p>
          <p className={`${muted} mt-1 text-xs tabular-nums`}>
            {stage.bots.toLocaleString()} {stage.bots === 1 ? 'bot' : 'bots'}
            <span aria-hidden="true"> · </span>
            {stage.active_1h.toLocaleString()} active in the last hour
          </p>
          <div className="mt-3 border-t border-[var(--color-border)] pt-2.5">
            {stage.last.length ? (
              <ul className="space-y-2.5">
                {newestActivity(stage.last, 3).map(({ at, who, text }) => (
                  <li key={JSON.stringify([at, who, text])} className="min-w-0">
                    <div className={`${muted} flex flex-wrap justify-between gap-x-2 text-xs [overflow-wrap:anywhere]`}>
                      <span className="font-medium">{who}</span>
                      <StudioTime at={at} className="tabular-nums" />
                    </div>
                    <p className="mt-0.5 text-sm leading-snug [overflow-wrap:anywhere]">{text}</p>
                  </li>
                ))}
              </ul>
            ) : <p className={`${muted} text-xs`}>No recent activity.</p>}
          </div>
        </>
      ) : (
        <p className={`${muted} mt-1 text-sm`}>
          {loading ? 'Fetching team data. Please wait.' : 'Team data unavailable.'}
        </p>
      )}
    </li>
  );
}

export function StudioView({ feed, embedded = false }: { feed: StudioFeed; embedded?: boolean }) {
  const { data, status } = feed;
  const stages = new Map(data?.pipeline.map((stage) => [stage.stage, stage] as const));
  const statusText = {
    loading: 'Connecting to the Studio feed…',
    live: 'Local feed connected',
    // Older servers can return a 404 without CORS headers, which looks like a network error.
    offline: data
      ? 'Studio offline. Showing the last update.'
      : 'Studio offline. Studio feed not live yet.',
    'not-live': data
      ? 'Studio feed not live yet. Showing the last update.'
      : 'Studio feed not live yet',
  }[status];

  const Heading = embedded ? 'h2' : 'h1';
  const SectionHeading = embedded ? 'h3' : 'h2';

  return (
    <div className={embedded ? 'min-w-0' : 'dark flex-1 overflow-y-auto bg-[var(--color-bg)] px-4 py-6 text-[var(--color-text)] sm:px-6'}>
      <div className="@container mx-auto max-w-[96rem] space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-b border-[var(--color-border)] pb-4">
          <div>
            <Heading className="text-2xl font-semibold tracking-tight">
              {data?.release.current
                ? `Desktop Studio · building RUDY Command v${data.release.current}`
                : 'Desktop Studio'}
            </Heading>
            <div className={`${muted} mt-1 flex flex-wrap items-baseline gap-x-3 text-sm`}>
              <span role="status">{statusText}</span>
              {data && <span>Updated <StudioTime at={data.updated} className="tabular-nums" /></span>}
            </div>
          </div>
          {data && (
            <div className={`${muted} rounded-lg bg-[var(--color-bg-tertiary)] px-3 py-2 text-sm`}>
              <ReleaseCountdown nextTrain={data.release.next_train} />
            </div>
          )}
        </header>

        {(data || embedded || status === 'loading') && (
          <section aria-labelledby="studio-pipeline">
            <SectionHeading id="studio-pipeline" className="mb-2 text-base font-semibold">Pipeline</SectionHeading>
            {data && !stages.size && <p className={`${muted} mb-2 text-sm`}>No team data yet.</p>}
            <ol className="grid gap-2.5 @min-[30rem]:grid-cols-2 @min-[42rem]:grid-cols-3 @min-[85rem]:grid-cols-6">
              {STAGES.map(([id, label]) => (
                <StageCard key={id} label={label} stage={stages.get(id)} embedded={embedded} loading={status === 'loading'} />
              ))}
            </ol>
          </section>
        )}

        {data && (
          <>
            <section aria-labelledby="studio-tickets">
              <SectionHeading id="studio-tickets" className="mb-2 text-base font-semibold">Ticket flow</SectionHeading>
              <ol className={`${panelBorder} grid grid-cols-2 gap-px overflow-hidden bg-[var(--color-border)] @min-[24rem]:grid-cols-3 @min-[36rem]:grid-cols-6`}>
                {TICKET_FLOW.map(([id, label]) => (
                  <li key={id} className="flex flex-wrap items-baseline justify-between gap-x-2 bg-[var(--color-bg-secondary)] px-3 py-2">
                    <span className={`${muted} text-sm`}>{label}</span>
                    <strong className="font-mono tabular-nums">{data.tickets[id].toLocaleString()}</strong>
                  </li>
                ))}
              </ol>
              {!TICKET_FLOW.some(([id]) => data.tickets[id] > 0) && (
                <p className={`${muted} mt-2 text-sm`}>No tickets yet.</p>
              )}
            </section>

            <section aria-labelledby="studio-releases">
              <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <SectionHeading id="studio-releases" className="text-base font-semibold">Release history</SectionHeading>
                {data.release.released_at && (
                  <span className={`${muted} text-xs`}>Latest release <StudioTime at={data.release.released_at} /></span>
                )}
              </div>
              {data.release.history.length ? (
                <ol className="flex flex-wrap gap-2">
                  {data.release.history.map(({ version, at, commit, changes }) => (
                    <li key={`${version}-${commit}-${at}`} className={`${panel} flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2 text-sm`}>
                      <strong>v{version}</strong>
                      <StudioTime at={at} className={`${muted} text-xs`} />
                      <code title={commit} className={`${muted} text-xs`}>{commit.slice(0, 7)}</code>
                      <span className={`${muted} text-xs`}>{changes.toLocaleString()} {changes === 1 ? 'change' : 'changes'}</span>
                    </li>
                  ))}
                </ol>
              ) : <p className={`${muted} text-sm`}>No releases recorded yet.</p>}
            </section>

            <section aria-labelledby="studio-feed">
              <SectionHeading id="studio-feed" className="mb-2 text-base font-semibold">Live feed</SectionHeading>
              {data.feed.length ? (
                <ol className={`${panel} divide-y divide-[var(--color-border)]`}>
                  {newestActivity(data.feed, 30).map(({ at, team, who, text }) => (
                    <li
                      key={JSON.stringify([at, team, who, text])}
                      className="grid gap-x-4 gap-y-1 px-3.5 py-2.5 text-sm [overflow-wrap:anywhere] @min-[48rem]:grid-cols-[8rem_13rem_minmax(0,1fr)]"
                    >
                      <StudioTime at={at} className={`${muted} text-xs tabular-nums`} />
                      <div>
                        <span className="font-medium">{who}</span>
                        <span className={`${muted} ml-2 text-xs`}>{team}</span>
                      </div>
                      <p>{text}</p>
                    </li>
                  ))}
                </ol>
              ) : <p className={`${muted} text-sm`}>No activity yet.</p>}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

export function StudioPage({ embedded = false }: { embedded?: boolean }) {
  const [feed, setFeed] = useState<StudioFeed>({ status: 'loading' });
  useEffect(() => startStudioPolling(setFeed), []);
  return <StudioView feed={feed} embedded={embedded} />;
}
