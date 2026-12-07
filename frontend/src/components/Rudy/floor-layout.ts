import type { RudyMission } from '../../lib/rudy-feed';

// Station order and status positions come from the RUDY preview floor.
const previewDepartments = [
  ['hq', 'HQ / Command'], ['intelligence', 'Intelligence'], ['school', 'School & Ops'],
  ['finance', 'Finance'], ['creative', 'Creative'], ['appdev', 'App Dev & UI'],
  ['media', 'Media & Org'], ['reliability', 'Reliability'], ['redteam', 'Red Team'],
  ['blueteam', 'Blue Team'], ['agentops', 'Agent Ops'], ['study', 'Product Study'],
  ['pathfinders', 'Pathfinders'], ['scouts', 'Scouts'],
] as const;
const departmentNames = new Map<string, string>(previewDepartments);
export type Zone = 'army' | 'models' | 'company';
export const departmentBuilding: Record<string, { building: string; zone: Zone }> = {
  hq: { building: 'Command tent', zone: 'army' },
  intelligence: { building: 'Intel bunker', zone: 'army' },
  scouts: { building: 'Scout treehouse', zone: 'army' },
  pathfinders: { building: 'Scout treehouse', zone: 'army' },
  redteam: { building: 'Red/Blue arena', zone: 'army' },
  blueteam: { building: 'Red/Blue arena', zone: 'army' },
  reliability: { building: 'Motor pool', zone: 'army' },
  agentops: { building: 'Motor pool', zone: 'army' },
  school: { building: 'Schoolhouse', zone: 'army' },
  creative: { building: '3D studio', zone: 'army' },
  media: { building: '3D studio', zone: 'army' },
  finance: { building: 'Exec tower', zone: 'company' },
  appdev: { building: 'Engineering foundry', zone: 'company' },
  study: { building: 'Design studio', zone: 'company' },
};
export const buildingFor = (id: string) => departmentBuilding[id] ?? { building: 'Command tent', zone: 'army' as Zone };
export const zoneRank = (id: string) => ({ army: 0, models: 1, company: 2 })[buildingFor(id).zone];
export const FLOOR_ASSIGNMENT_LIMIT = 40;

export const statusTokens = {
  queued: '--color-text-secondary',
  working: '--color-accent-amber',
  waiting: '--color-warning',
  reviewing: '--color-accent',
  blocked: '--color-error',
  done: '--color-success',
  cancelled: '--color-text-tertiary',
};

export const departmentId = ({ department }: RudyMission) => department || 'hq';
export const departmentLabel = (id: string) => departmentNames.get(id) ?? id;

export function floorDepartments(missions: RudyMission[]) {
  return [...new Set([...departmentNames.keys(), ...missions.map(departmentId)])];
}

export function isActiveMission({ status }: RudyMission) {
  return status !== 'done' && status !== 'cancelled';
}

export function statusToken(status: string) {
  return Object.prototype.hasOwnProperty.call(statusTokens, status)
    ? statusTokens[status as keyof typeof statusTokens] : '--color-text-secondary';
}
