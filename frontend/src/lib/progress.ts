export function missionProgress(missions: { status: string, department?: string }[]) {
    const result: {
        total: number,
        done: number,
        running: number,
        blocked: number,
        percentDone: number,
        [key: string]: any
    } = {
        total: 0,
        done: 0,
        running: 0,
        blocked: 0,
        percentDone: 0
    };

    const departmentStats: Record<string, typeof result> = {};

    missions.forEach(mission => {
        result.total++;
        if (mission.department) {
            if (!departmentStats[mission.department]) {
                departmentStats[mission.department] = { total: 0, done: 0, running: 0, blocked: 0, percentDone: 0 };
            }
            departmentStats[mission.department].total++;
        }

        switch (mission.status) {
            case 'done':
                result.done++;
                if (mission.department) {
                    departmentStats[mission.department].done++;
                }
                break;
            case 'running':
                result.running++;
                if (mission.department) {
                    departmentStats[mission.department].running++;
                }
                break;
            case 'blocked':
                result.blocked++;
                if (mission.department) {
                    departmentStats[mission.department].blocked++;
                }
                break;
        }
    });

    result.percentDone = result.total > 0 ? Math.round((result.done / result.total) * 100) : 0;
    for (const department in departmentStats) {
        departmentStats[department].percentDone = departmentStats[department].total > 0 ? Math.round((departmentStats[department].done / departmentStats[department].total) * 100) : 0;
    }

    return { ...result, ...departmentStats };
}

export type ProgressMission = {
    id: string; playbook: string; status: string; step: number; total_steps: number;
    department?: string | null; worker?: string | null; updated?: number;
};
export type ProgressGroup = {
    id: string; label: string; total: number; done: number; running: number; blocked: number; waiting: number;
    percent: number; current: ProgressMission | null; blockedMissions: ProgressMission[]; lastDone: ProgressMission | null;
};

const RUNNING = new Set(['running', 'working']);
const WAITING = new Set(['queued', 'waiting', 'pending', 'reviewing']);

export const plainPlaybook = (playbook: string): string => {
    const [head, ...rest] = playbook.split('.');
    const words = (rest.length ? rest.join(' ') : head).replace(/[_-]+/g, ' ').trim();
    return rest.length ? `${head[0]?.toUpperCase() ?? ''}${head.slice(1)}: ${words}` : words;
};

/** Plain-words "what is it doing now" for a mission, with no codes or JSON. */
export function currentStepText(m: ProgressMission): string {
    const what = plainPlaybook(m.playbook);
    if (m.status === 'done') return `Finished: ${what}`;
    if (m.status === 'cancelled') return `Stopped: ${what}`;
    if (m.status === 'blocked') return `Stuck on ${what}`;
    const n = m.total_steps > 0 ? ` (step ${Math.min(Math.max(0, m.step) + 1, m.total_steps)} of ${m.total_steps})` : '';
    return `${WAITING.has(m.status) ? 'Next up' : 'Working on'}: ${what}${n}`;
}

/** Per-division progress for the Progress panel. Cancelled missions are left out of the percentage. */
export function divisionProgress(missions: ProgressMission[], label: (id: string) => string = (id) => id): ProgressGroup[] {
    const groups = new Map<string, ProgressGroup>();
    for (const m of missions) {
        const id = (m.department || 'unassigned').toString();
        const g = groups.get(id) ?? { id, label: label(id), total: 0, done: 0, running: 0, blocked: 0, waiting: 0, percent: 0, current: null, blockedMissions: [], lastDone: null };
        groups.set(id, g);
        if (m.status === 'cancelled') continue;
        g.total++;
        if (m.status === 'done') { g.done++; if (!g.lastDone || (m.updated ?? 0) > (g.lastDone.updated ?? 0)) g.lastDone = m; }
        else if (m.status === 'blocked') { g.blocked++; g.blockedMissions.push(m); }
        else if (RUNNING.has(m.status)) { g.running++; if (!g.current || !RUNNING.has(g.current.status)) g.current = m; }
        else if (WAITING.has(m.status)) { g.waiting++; g.current ??= m; }
    }
    for (const g of groups.values()) {
        g.percent = g.total ? Math.round((g.done / g.total) * 100) : 0;
        g.current ??= g.blockedMissions[0] ?? g.lastDone;
    }
    return [...groups.values()].sort((a, b) => b.blocked - a.blocked || b.running - a.running || a.label.localeCompare(b.label));
}
