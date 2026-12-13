// The six island buildings and what each one does in the app.
export type BuildingId = 'chat' | 'files' | 'research' | 'build' | 'power' | 'settings';
export type Building = { id: BuildingId; label: string; emoji: string; color: string; glb: string; at: [number, number]; hint: string };

export const BUILDINGS: Building[] = [
  { id: 'research', label: 'Research', emoji: '🔭', color: '#a855f7', glb: 'intel', at: [-14, -9], hint: 'Deep answers, step by step' },
  { id: 'chat', label: 'Chat HQ', emoji: '💬', color: '#3b82f6', glb: 'command', at: [0, -12], hint: 'New chat and past chats' },
  { id: 'build', label: 'Workshop', emoji: '🛠️', color: '#ef4444', glb: 'foundry', at: [14, -9], hint: 'Write and fix code' },
  { id: 'files', label: 'Library', emoji: '📚', color: '#f59e0b', glb: 'library', at: [-15, 4], hint: 'Find a file and ask about it' },
  { id: 'power', label: 'Power Plant', emoji: '⚡', color: '#22c55e', glb: 'armory', at: [15, 4], hint: 'Models and your PC power' },
  { id: 'settings', label: 'Settings', emoji: '⚙️', color: '#64748b', glb: 'helpdesk', at: [0, 2.5], hint: 'How RUDY behaves' },
];
