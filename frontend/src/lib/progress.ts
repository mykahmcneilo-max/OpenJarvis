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
                departmentStats[mission.department] = { ...result };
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
