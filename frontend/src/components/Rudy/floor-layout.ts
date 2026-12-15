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
