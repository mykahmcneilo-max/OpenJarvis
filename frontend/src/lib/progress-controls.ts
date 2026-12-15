// The small edits the Progress panel offers. The backend lets the command window cancel and retry only;
// pause, resume and priority are shown disabled as "coming soon".

export type MissionControl = { id: 'cancel' | 'retry' | 'pause' | 'resume' | 'priority'; label: string; enabled: boolean; note?: string };

export function missionControls(status: string, paused = false): MissionControl[] {
  const live = status !== 'done' && status !== 'cancelled';
  return [
    { id: 'retry', label: 'Retry', enabled: status === 'blocked' },
    { id: 'cancel', label: 'Cancel', enabled: live },
    { id: paused ? 'resume' : 'pause', label: paused ? 'Resume' : 'Pause', enabled: false, note: 'coming soon' },
    { id: 'priority', label: 'Priority', enabled: false, note: 'coming soon' },
  ];
}
