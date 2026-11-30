import { lazy, Suspense, useCallback, useState, useSyncExternalStore } from 'react';
import { RudyFloor } from '../components/Rudy/RudyFloor';
import { RudyIntelligence } from '../components/Rudy/RudyIntelligence';
import { departmentId, departmentLabel, FLOOR_ASSIGNMENT_LIMIT, floorDepartments, statusTokens } from '../components/Rudy/floor-layout';
import { rudyControl, rudyMuted, rudyPanel, RudyMissionInspector, RudyWorkerList } from '../components/Rudy/RudyWorkers';
import { useRudyFeed, type RudyMission, type RudyOrg, type RudyReport } from '../lib/rudy-feed';
import { RudyReportCards } from './RudyCommandPage';
import { StudioPage } from './StudioPage';

const JarvisMenuButtons = lazy(() => import('../components/Jarvis/JarvisPanels').then((m) => ({ default: m.JarvisMenuButtons })));
const JarvisDock = lazy(() => import('../components/Jarvis/JarvisPanels').then((m) => ({ default: m.JarvisDock })));
const RudyWorld3D = lazy(() => import('../components/Rudy/RudyWorld3D'));

type View = 'command' | 'missions' | 'intelligence';
const titles: Record<View, string> = { command: 'Command', missions: 'Missions', intelligence: 'Intelligence' };
const emptyMissions: RudyMission[] = [];
const reduceQuery = '(prefers-reduced-motion: reduce)';

function subscribeToMotionPreference(callback: () => void) {
  const preference = window.matchMedia(reduceQuery);
  preference.addEventListener('change', callback);
  return () => preference.removeEventListener('change', callback);
}

function CommandReports() {
  const report = useRudyFeed<RudyReport>('report');
  const org = useRudyFeed<RudyOrg>('org');
  return <RudyReportCards report={report} org={org} themed />;
}

export function RudyMissionBoard({ view, missions }: { view: View; missions: RudyMission[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [listMode, setListMode] = useState(false);
  const [canvasUnavailable, setCanvasUnavailable] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [department, setDepartment] = useState('');
  const [status, setStatus] = useState('');
  const prefersReducedMotion = useSyncExternalStore(
    subscribeToMotionPreference, () => window.matchMedia(reduceQuery).matches, () => true,
  );
  const showFloor = view === 'command' && !listMode && !prefersReducedMotion && !canvasUnavailable;
  const selected = missions.find(({ id }) => id === selectedId);
  const showList = useCallback(() => setListMode(true), []);
  const useFallbackList = useCallback(() => setCanvasUnavailable(true), []);
  const useFlatFloor = useCallback(() => setWebglUnavailable(true), []);

  function selectStation(id: string) {
    setDepartment(id);
    showList();
  }

  const departments = floorDepartments(missions);
  const rows = missions.filter((mission) => (!department || departmentId(mission) === department)
    && (!status || mission.status === status));

  // On the Command map the floor takes the full width; the inspect panel appears only once something
  // is selected (details on demand), instead of an empty "Select a worker" panel squeezing the map.
  const mapFirst = view === 'command' && showFloor;
  return (
    <div className={`grid items-start gap-4 ${mapFirst ? '' : '@min-[49rem]:grid-cols-[minmax(0,1fr)_minmax(17rem,22rem)]'}`}>
      <section aria-label={view === 'command' ? 'Operations floor' : titles[view]} className="min-w-0 space-y-3">
        {view === 'command' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Operations floor</h2>
            {!prefersReducedMotion && !canvasUnavailable && (
              <button type="button" className={rudyControl} onClick={() => {
                setListMode(showFloor);
                if (!showFloor) setDepartment('');
              }}>{showFloor ? 'Worker list' : 'Show floor'}</button>
            )}
            {prefersReducedMotion && <span className={rudyMuted}>Worker list · reduced motion</span>}
            {canvasUnavailable && !prefersReducedMotion && <span className={rudyMuted}>Worker list · canvas unavailable</span>}
          </div>
        )}
        {showFloor ? (
          <div className={`${rudyPanel} space-y-2 p-2`}>
            {webglUnavailable ? (
              <RudyFloor missions={missions} selectedId={selectedId} onSelect={setSelectedId}
                onStationSelect={selectStation} onUnavailable={useFallbackList} />
            ) : (
              <Suspense fallback={<p className={`${rudyMuted} p-4`}>Loading Field HQ…</p>}>
                <RudyWorld3D missions={missions} selectedId={selectedId} onSelect={setSelectedId}
                  onStationSelect={selectStation} onUnavailable={useFlatFloor} immersive
                  detail={selected ? <RudyMissionInspector mission={selected} operator={false} /> : undefined}
                  onCloseDetail={() => setSelectedId(null)}
                  menuExtra={view === 'command' ? <Suspense fallback={null}><JarvisMenuButtons /></Suspense> : undefined} />
              </Suspense>
            )}
            <ul aria-label="Worker status legend" className={`${rudyMuted} flex flex-wrap gap-x-4 gap-y-1 px-2 py-1`}>
              {Object.entries(statusTokens).map(([label, token]) => (
                <li key={label} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="size-2 rounded-full" style={{ background: `var(${token})` }} />
                  {label}
                </li>
              ))}
            </ul>
            {missions.length > FLOOR_ASSIGNMENT_LIMIT && <p className={`${rudyMuted} px-2 pb-1`}>
              Showing {FLOOR_ASSIGNMENT_LIMIT} of {missions.length} assignments. Open the worker list to see all.
            </p>}
          </div>
        ) : (
          <>
            {view === 'command' && missions.length > 0 && <label className={`${rudyMuted} flex flex-wrap items-center gap-2`}>
              Department
              <select className={`${rudyControl} bg-[var(--color-bg-secondary)]`} value={department}
                onChange={(event) => setDepartment(event.target.value)}>
                <option value="">All departments</option>
                {departments.map((id) => <option value={id} key={id}>{departmentLabel(id)}</option>)}
              </select>
            </label>}
            {view === 'missions' && missions.length > 0 && <label className={`${rudyMuted} flex flex-wrap items-center gap-2`}>
              Status
              <select className={`${rudyControl} bg-[var(--color-bg-secondary)]`} value={status}
                onChange={(event) => setStatus(event.target.value)}>
                <option value="">All statuses</option>
                {[...new Set([...Object.keys(statusTokens), ...missions.map((mission) => mission.status)])].map((value) => (
                  <option value={value} key={value}>{value}</option>
                ))}
              </select>
            </label>}
            {rows.length > 0 && <RudyWorkerList missions={rows} selectedId={selectedId} onSelect={setSelectedId}
              label={view === 'command' ? 'Workers' : titles[view]} />}
            {missions.length > 0 && !rows.length && <p className={rudyMuted}>No assignments match this filter.</p>}
          </>
        )}
      </section>
      {(!mapFirst || selected) && <RudyMissionInspector mission={selected} operator={view === 'missions'} />}
    </div>
  );
}

function isIntelligenceMission(mission: RudyMission) {
  return mission.playbook === 'cartographer' || mission.playbook.startsWith('intel.')
    || ['intelligence', 'scouts', 'study', 'pathfinders'].includes(departmentId(mission));
}

export function RudyOperationsPage({ view }: { view: View }) {
  const missions = useRudyFeed<RudyMission[]>('missions', 1500);
  const rows = missions.data ?? emptyMissions;
  const visible = view === 'intelligence' ? rows.filter(isIntelligenceMission) : rows;
  const feedStatus = missions.unavailable
    ? missions.data ? 'Mission feed offline. Showing the last update.' : 'RUDY mission feed unavailable.'
    : missions.data ? 'Connected to local RUDY' : 'Connecting to local RUDY…';

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--color-bg)] px-4 py-6 text-[var(--color-text)] sm:px-6">
      <div className="@container mx-auto max-w-[96rem] space-y-6">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">{titles[view]}</h1>
          <p role="status" className={rudyMuted}>{feedStatus}</p>
        </header>
        {view === 'command' && <Suspense fallback={null}><JarvisDock /></Suspense>}
        {view === 'intelligence' && <RudyIntelligence />}
        {missions.data && !visible.length && <p className={rudyMuted}>
          {view === 'intelligence' ? 'No intelligence missions reported.' : 'No missions yet.'}
        </p>}
        <RudyMissionBoard key={view} view={view} missions={visible} />
        {view === 'command' && <>
          <StudioPage embedded />
          <CommandReports />
        </>}
      </div>
    </div>
  );
}
