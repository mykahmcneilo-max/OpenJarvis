import {
  useRudyFeed, type RudyFeed as Feed, type RudyMission as Mission,
  type RudyOrg as Org, type RudyReport as Report,
} from '../lib/rudy-feed';

const card = 'rounded-xl border border-border bg-card p-4';
const muted = 'text-sm text-muted-foreground';
const themedCard = 'rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4';
const themedMuted = 'text-sm text-[var(--color-text-secondary)]';
const count = (value: number | null) => value?.toLocaleString() ?? 'Unknown';

export function RudyReportCards({ report, org, themed = false }: {
  report: Feed<Report>;
  org: Feed<Org>;
  themed?: boolean;
}) {
  const surfaceClass = themed ? themedCard : card;
  const mutedClass = themed ? themedMuted : muted;
  const departments = new Map<string, number>();
  const seats = org.data?.seats ?? [];
  for (const { branch, department } of seats) {
    const label = `${branch} / ${department}`;
    departments.set(label, (departments.get(label) ?? 0) + 1);
  }
  const teams = report.data?.teams ?? [];
  const usage = report.data?.usage;

  return (
    <>
        <section aria-label="RUDY Usage Summary" className={`${surfaceClass} flex flex-wrap gap-x-8 gap-y-2 text-sm`}>
          {usage ? <>
            <span>Local tokens <strong>{count(usage.local_tokens)}</strong></span>
            <span>Premium calls <strong>{count(usage.premium_calls)}</strong></span>
            <span>Preview premium calls <strong>{count(usage.preview_premium_calls)}</strong></span>
          </> : <span className={mutedClass}>{report.unavailable ? 'Usage unavailable.' : 'Loading usage…'}</span>}
          {themed && report.unavailable && usage && <span className={mutedClass}>Showing the last report.</span>}
        </section>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Teams</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {teams.map((team) => (
              <li key={team.id} className={surfaceClass}>
                <h3 className="font-medium">{team.name}</h3>
                <p className={mutedClass}>{count(team.member_count)} members</p>
              </li>
            ))}
          </ul>
          {!teams.length && <p className={mutedClass}>{report.data ? 'No teams reported.' : report.unavailable ? 'Teams unavailable.' : 'Loading teams…'}</p>}
        </section>
        {(org.data || org.unavailable) && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Bot departments</h2>
            {org.unavailable && <p className={mutedClass}>Org data unavailable. Showing the last seat counts, if available.</p>}
            {org.data && <p className={mutedClass}>{seats.length ? `${seats.length} bot seats` : 'No bot seats reported.'}</p>}
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[...departments].map(([label, seats]) => (
                <li key={label} className={surfaceClass}>{label}<p className={mutedClass}>{seats} bot seats</p></li>
              ))}
            </ul>
          </section>
        )}
    </>
  );
}

export function RudyCommandView({ missions, report, org }: {
  missions: Feed<Mission[]>;
  report: Feed<Report>;
  org: Feed<Org>;
}) {
  const rows = missions.data ?? [];
  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="mx-auto max-w-5xl space-y-8">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">RUDY Command</h1>
          <p className={muted} role="status">
            {missions.unavailable && report.unavailable
              ? 'RUDY offline or unavailable. Any displayed data is from the last successful refresh.'
              : missions.unavailable || report.unavailable
                ? 'Some RUDY data is unavailable. Affected sections show their last successful refresh, if available.'
                : missions.data && report.data ? 'Connected to local RUDY' : 'Connecting to local RUDY…'}
          </p>
        </header>
        <RudyReportCards report={report} org={org} />
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Missions</h2>
          {!rows.length && <p className={muted}>{missions.data ? 'No missions yet.' : missions.unavailable ? 'Missions unavailable.' : 'Loading missions…'}</p>}
          <ul className="space-y-2">
            {rows.map((mission) => {
              const total = mission.total_steps;
              const completed = Math.max(0, Math.min(mission.step, total));
              return (
                <li key={mission.id} className={card}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-medium">{mission.playbook}</h3>
                    <span className={muted}>{mission.status}</span>
                  </div>
                  {total > 0 ? (
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <span className={muted}>Step {Math.min(completed + 1, total)} of {total}</span>
                      <progress aria-label={`${mission.playbook} steps completed`} value={completed} max={total} />
                      <span className={muted}>{Math.round(100 * completed / total)}%</span>
                    </div>
                  ) : <p className={muted}>Step count unavailable.</p>}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

export function RudyCommandPage() {
  const missions = useRudyFeed<Mission[]>('missions');
  const report = useRudyFeed<Report>('report');
  const org = useRudyFeed<Org>('org');
  return <RudyCommandView missions={missions} report={report} org={org} />;
}
