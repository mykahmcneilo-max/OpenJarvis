import { useEffect, useRef, useState } from 'react';
import {
  runMissionAction, useRudyFeed, type RudyDiagnosis, type RudyFeed, type RudyMission, type RudyMissionDetail,
} from '../../lib/rudy-feed';
import { departmentId, departmentLabel, statusToken } from './floor-layout';

export const rudyPanel = 'rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
export const rudyMuted = 'text-sm text-[var(--color-text-secondary)]';
export const rudyControl = 'cursor-pointer rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm hover:bg-[var(--color-bg-tertiary)] focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]';
const inspectorId = 'rudy-mission-inspector';

function MissionStatus({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-medium">
      <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: `var(${statusToken(status)})` }} />
      {status}
    </span>
  );
}

export function RudyWorkerList({ missions, selectedId, onSelect, label = 'Workers' }: {
  missions: RudyMission[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  label?: string;
}) {
  return (
    <ul aria-label={label} className={`${rudyPanel} divide-y divide-[var(--color-border)]`}>
      {missions.map((mission) => {
        const total = mission.total_steps;
        const completed = Math.max(0, Math.min(mission.step, total));
        const selected = selectedId === mission.id;
        return (
          <li key={mission.id}>
            <button type="button" aria-controls={inspectorId} aria-pressed={selected}
              onClick={() => onSelect(mission.id)}
              className={`grid w-full cursor-pointer gap-x-4 gap-y-1 rounded-lg px-3 py-2.5 text-left text-sm [overflow-wrap:anywhere] hover:bg-[var(--color-bg-tertiary)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-accent)] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--color-accent)] sm:grid-cols-[minmax(0,1fr)_auto] ${selected ? 'bg-[var(--color-accent-subtle)]' : ''}`}>
              <span className="font-medium">{label === 'Missions' && <span className={rudyMuted}>Owner · </span>}{mission.worker || 'Unassigned worker'}</span>
              <MissionStatus status={mission.status} />
              <span className={rudyMuted}>{mission.playbook} · {departmentLabel(departmentId(mission))}</span>
              <span className={rudyMuted}>
                {total > 0 ? `Step ${Math.min(completed + 1, total)} of ${total} · ${Math.round(100 * completed / total)}%` : 'Step count unavailable'}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function nextStep(mission: RudyMission, detail?: RudyMissionDetail) {
  if (mission.status === 'done') return 'Mission complete.';
  const step = detail?.playbook_steps[detail.step];
  if (step) return step;
  return mission.total_steps > mission.step ? `Step ${mission.step + 1} of ${mission.total_steps}` : 'No next step recorded.';
}

function evidenceText(detail: RudyMissionDetail['events'][number]['detail']) {
  return [detail.step, detail.evidence ?? detail.reason, detail.route, detail.model, detail.next]
    .filter((item): item is string => typeof item === 'string' && item.length > 0)
    .join(' · ');
}

function MissionOperator({ mission, detail }: {
  mission: RudyMission;
  detail: RudyFeed<RudyMissionDetail>;
}) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const data = detail.data;
  const canRetry = data?.operator_actions?.includes('retry');
  const canCancel = data?.operator_actions?.includes('cancel');
  const terminal = ['done', 'cancelled'].includes(mission.status);
  const disabled = busy || detail.unavailable;
  const canResolve = mission.status === 'blocked' && data?.ambiguous && canRetry;

  async function submit(action: 'cancel' | 'retry', resolve?: 'done' | 'rerun') {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNotice('');
    try {
      if (await runMissionAction(mission.id, action, resolve, (message) => window.confirm(message))) {
        setNotice(action === 'cancel' ? 'Mission cancelled.' : 'Retry queued.');
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'RUDY action failed.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const missing = (label: string) => (
    <span key={label} className="flex flex-wrap items-center gap-2">
      <button type="button" className={rudyControl} disabled aria-label={`{label}`} >{label}</button>
      <span className={rudyMuted}>needs backend M3A</span>
    </span>
  );

  return (
    <div className="space-y-3 text-sm">
      <h4 className="font-semibold">Approvals needed</h4>
      {data?.approvals_needed?.length ? (
        <ul className="list-disc pl-5">{data.approvals_needed.map((approval) => <li key={approval}>{approval}</li>)}</ul>
      ) : !data?.ambiguous && <p className={rudyMuted}>{data?.approvals_needed ? 'None pending.' : 'No approvals reported.'}</p>}
      {data?.ambiguous && (
        <div className="space-y-2">
          <p>Confirm whether the interrupted step already ran.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={rudyControl} disabled={disabled || !canResolve}
              onClick={() => void submit('retry', 'done')}>It ran, continue</button>
            <button type="button" className={rudyControl} disabled={disabled || !canResolve}
              onClick={() => void submit('retry', 'rerun')}>Run it again</button>
          </div>
        </div>
      )}
      <h4 className="font-semibold">Operator actions</h4>
      <div className="flex flex-wrap gap-2">
        {canCancel ? <button type="button" className={rudyControl} disabled={disabled || terminal}
          onClick={() => void submit('cancel')}>Cancel mission</button> : missing('Cancel mission')}
        {canRetry ? <button type="button" className={rudyControl}
          disabled={disabled || mission.status !== 'blocked' || data?.ambiguous}
          onClick={() => void submit('retry')}>Retry failed step</button> : missing('Retry failed step')}
      </div>
      <div className="space-y-2">
        {['Pause', 'Resume', 'Reassign', 'Choose approved fallback'].map(missing)}
      </div>
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

export function RudyMissionInspectorView({ mission, detail, operator = false }: {
  mission: RudyMission;
  detail: RudyFeed<RudyMissionDetail>;
  operator?: boolean;
}) {
  const [showDiagnosis, setShowDiagnosis] = useState(false);
  const diagnosis = useRudyFeed<RudyDiagnosis>(showDiagnosis ? `diagnose/${encodeURIComponent(mission.id)}` : null);
  const evidence = detail.data?.events.slice(-12).reverse();
  const result = detail.data?.result;
  const output = result?.output;

  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <div>
        <h3 className="text-base font-semibold">{mission.worker || 'Unassigned worker'}</h3>
        <p className={rudyMuted}><MissionStatus status={mission.status} /> · {departmentLabel(departmentId(mission))}</p>
      </div>
      <dl className="space-y-2 text-sm">
        {operator && <>
          <div><dt className="font-medium">Owner</dt><dd>{mission.worker || 'Unassigned worker'}</dd></div>
          <div><dt className="font-medium">Progress</dt><dd>{mission.total_steps > 0
            ? `Step ${Math.min(Math.max(0, detail.data?.step ?? mission.step) + 1, mission.total_steps)} of ${mission.total_steps}`
            : 'Step count unavailable'}</dd></div>
          <div>
            <dt className="font-medium">Dependencies</dt>
            <dd>{detail.data?.dependencies?.length ? <ul className="list-disc pl-5">
              {detail.data.dependencies.map((dependency) => <li key={dependency}>{dependency}</li>)}
            </ul> : detail.data?.dependencies ? 'None recorded.' : 'No dependencies reported.'}</dd>
          </div>
        </>}
        <div>
          <dt className="font-medium">Assignment</dt>
          <dd>{mission.playbook}</dd>
        </div>
        <div>
          <dt className="font-medium">Next step</dt>
          <dd>{nextStep(mission, detail.data)}</dd>
        </div>
      </dl>
      {result?.blocker && <p className="text-sm"><strong>Blocker</strong> · {result.blocker}</p>}
      {output != null && <div>
        <h4 className="text-sm font-semibold">Result</h4>
        <p className="whitespace-pre-wrap text-sm">{typeof output === 'string' ? output : JSON.stringify(output, null, 2)}</p>
        {operator && <dl className={rudyMuted}>
          <div><dt className="font-medium">Source</dt><dd>{result?.source || 'Source unavailable'}</dd></div>
          <div><dt className="font-medium">Source date</dt><dd>{result?.date || 'Source date unavailable'}</dd></div>
          {typeof mission.updated === 'number' && Number.isFinite(mission.updated) && (
            <div><dt className="font-medium">Mission updated</dt>
              <dd>{new Date(mission.updated * 1000).toLocaleString()}</dd>
            </div>
          )}
        </dl>}
      </div>}
      {operator && <MissionOperator mission={mission} detail={detail} />}
      <div>
        <button type="button" className={rudyControl} aria-expanded={showDiagnosis} aria-controls="rudy-diagnosis"
          onClick={() => setShowDiagnosis((show) => !show)}>Diagnose</button>
        <div id="rudy-diagnosis" className="pt-2 text-sm" hidden={!showDiagnosis}>
          {diagnosis.unavailable && <p role="status">Diagnosis unavailable.</p>}
          {diagnosis.data ? (
            <dl className="space-y-1">
              {diagnosis.data.failed_step && <div><dt className="font-medium">Saved step</dt><dd>{diagnosis.data.failed_step}</dd></div>}
              {diagnosis.data.blocker && diagnosis.data.blocker !== result?.blocker && <div><dt className="font-medium">Blocker</dt><dd>{diagnosis.data.blocker}</dd></div>}
              <div><dt className="font-medium">Next action</dt><dd>{diagnosis.data.next}</dd></div>
            </dl>
          ) : !diagnosis.unavailable && <p role="status">Loading diagnosis…</p>}
        </div>
      </div>
      <div>
        <h4 className="text-sm font-semibold">Evidence</h4>
        {detail.unavailable && <p className={rudyMuted}>{detail.data ? 'Showing the last evidence received.' : 'Evidence unavailable.'}</p>}
        {evidence?.length ? (
          <ul className="mt-2 space-y-2 text-sm">
            {evidence.map(({ id, kind, detail: event }) => (
              <li key={id} className="border-l-2 border-[var(--color-border)] pl-2">
                <div className="font-medium">{kind.replace(/_/g, ' ')}</div>
                <div className={rudyMuted}>{evidenceText(event)}</div>
              </li>
            ))}
          </ul>
        ) : !detail.unavailable && <p className={rudyMuted}>{evidence ? 'No evidence recorded.' : 'Loading evidence…'}</p>}
      </div>
    </div>
  );
}

export function RudyMissionInspector({ mission, operator = false }: { mission?: RudyMission; operator?: boolean }) {
  const id = mission?.id;
  const heading = useRef<HTMLHeadingElement>(null);
  const detail = useRudyFeed<RudyMissionDetail>(id ? `missions/${encodeURIComponent(id)}` : null, 1500);
  useEffect(() => {
    if (id) heading.current?.focus();
  }, [id]);
  return (
    <aside id={inspectorId} className={`${rudyPanel} min-w-0 self-start space-y-3 p-4 @min-[49rem]:sticky @min-[49rem]:top-0`} aria-labelledby="rudy-inspector-heading">
      <h2 id="rudy-inspector-heading" ref={heading} tabIndex={-1} className="text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]">Inspect assignment</h2>
      {mission
        ? <RudyMissionInspectorView key={mission.id} mission={mission} detail={detail} operator={operator} />
        : <p className={rudyMuted}>Select a worker or mission.</p>}
    </aside>
  );
}
