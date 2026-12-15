import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startStudioPolling, StudioView, type StudioData } from './StudioPage';

const updated = '2026-11-19T14:00:00Z';
const empty: StudioData = {
  updated,
  release: { current: '1.0.0', released_at: updated, next_train: null, history: [] },
  pipeline: [],
  tickets: { backlog: 0, todo: 0, doing: 0, review: 0, build: 0, done: 0 },
  feed: [],
};
const full: StudioData = {
  ...empty,
  release: {
    ...empty.release,
    next_train: '2026-11-19T15:10:05Z',
    history: [{ version: '0.9.0', at: updated, commit: 'a1b2c3d', changes: 7 }],
  },
  pipeline: [
    { stage: 'attack', team: 'Security Team', bots: 2, active_1h: 0, last: [] },
    {
      stage: 'inspire',
      team: 'Inspiration Team',
      bots: 5,
      active_1h: 2,
      last: [
        { at: '2026-11-19T13:15:00Z', who: 'Scout', text: 'Older stage note' },
        { at: updated, who: 'Scout', text: 'Reviewed layout references' },
        { at: '2026-11-19T13:45:00Z', who: 'Scout', text: 'Compared release boards' },
        { at: '2026-11-19T13:30:00Z', who: 'Scout', text: 'Saved a timeline idea' },
      ],
    },
    { stage: 'build', team: 'Engineering Team', bots: 9, active_1h: 0, last: [] },
    { stage: 'critique', team: 'Critique Team', bots: 3, active_1h: 0, last: [] },
    { stage: 'test', team: 'QA Team', bots: 4, active_1h: 0, last: [] },
    { stage: 'review', team: 'Review Team', bots: 6, active_1h: 0, last: [] },
  ],
  tickets: { ...empty.tickets, doing: 12 },
  feed: Array.from({ length: 31 }, (_, index) => ({
    at: new Date(Date.parse(updated) - index * 60000).toISOString(),
    team: 'QA Team',
    who: 'Smoke Tester',
    text: `Test run ${index + 1} complete`,
  })).reverse(),
};

const fetchMock = vi.fn<typeof fetch>();
let stopPolling: (() => void) | undefined;

async function openStudio() {
  const snapshots = vi.fn<Parameters<typeof startStudioPolling>[0]>();
  stopPolling = startStudioPolling(snapshots);
  await vi.advanceTimersByTimeAsync(0);
  return () => {
    const feed = snapshots.mock.lastCall?.[0] ?? ({ status: 'loading' } as const);
    return renderToStaticMarkup(<StudioView feed={feed} />);
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(updated));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  stopPolling?.();
  stopPolling = undefined;
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Desktop Studio', () => {
  it('loads the release, pipeline, tickets and bounded activity lists', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(full));
    const render = await openStudio();

    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:8000/v1/rudy/studio', {
      cache: 'no-store', credentials: 'omit', headers: {}, redirect: 'error', signal: expect.any(AbortSignal),
    });
    const html = render();
    expect(html).toContain('Desktop Studio · building RUDY Command v1.0.0');
    expect(html).toContain('1h 10m 05s');
    expect(html).toMatch(/>Inspire<.*>Build<.*>Critique<.*>Test<.*>Review<.*>Attack</);
    expect(html).toContain('Inspiration Team');
    expect(html).toContain('2 active in the last hour');
    expect(html.match(/motion-safe:animate-pulse/g)).toHaveLength(1);
    expect(html).toContain('Saved a timeline idea');
    expect(html).not.toContain('Older stage note');
    expect(html).toContain('Ticket flow');
    expect(html).toContain('>12<');
    expect(html).toContain('Smoke Tester');
    expect(html.indexOf('Test run 1 complete')).toBeLessThan(html.indexOf('Test run 30 complete'));
    expect(html).not.toContain('Test run 31 complete');
    expect(html).toContain('v0.9.0');
    expect(html).toContain('a1b2c3d');
    expect(html).toContain('7 changes');
  });

  it('shows empty states when the API has no activity', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(empty));
    const render = await openStudio();

    expect(render()).toContain('No team data yet.');
    expect(render()).toContain('No tickets yet.');
    expect(render()).toContain('No activity yet.');
    expect(render()).toContain('No releases recorded yet.');
    expect(render()).toContain('No release train scheduled');
  });

  it('polls every ten seconds, holds the last snapshot offline and recovers', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(full))
      .mockRejectedValueOnce(new TypeError('Connection failed'))
      .mockResolvedValueOnce(Response.json(empty));
    const render = await openStudio();

    await vi.advanceTimersByTimeAsync(9999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(render()).toContain('Studio offline. Showing the last update.');
    expect(render()).toContain('Reviewed layout references');

    await vi.advanceTimersByTimeAsync(10000);
    expect(render()).toContain('No activity yet.');
    expect(render()).not.toContain('Studio offline');
  });

  it('shows the not-live state for a missing endpoint', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    const render = await openStudio();

    expect(render()).toContain('Studio feed not live yet');
  });

  it('shows loading until the first request settles and handles an unreachable feed', async () => {
    let rejectRequest!: (reason: Error) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((_, reject) => {
      rejectRequest = reject;
    }));
    const render = await openStudio();
    expect(render()).toContain('Connecting to the Studio feed');

    rejectRequest(new TypeError('Failed to fetch'));
    await vi.advanceTimersByTimeAsync(0);
    expect(render()).toContain('Studio offline.');
    expect(render()).toContain('Studio feed not live yet');
  });
});
