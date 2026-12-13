// The island buildings and what each one does in the app (user, 2026-12-13: "the building should have a purpose").
export type BuildingId = 'chat' | 'files' | 'research' | 'build' | 'crew' | 'missions' | 'phone' | 'settings';
export type Building = { id: BuildingId; label: string; emoji: string; color: string; glb: string; at: [number, number]; hint: string };

export const BUILDINGS: Building[] = [
  { id: 'research', label: 'Research', emoji: '🔭', color: '#a855f7', glb: 'intel', at: [-21, -11], hint: 'Deep answers, thought through step by step' },
  { id: 'chat', label: 'Chat HQ', emoji: '💬', color: '#3b82f6', glb: 'command', at: [-7, -13], hint: 'Start a new chat or open an old one' },
  { id: 'build', label: 'Workshop', emoji: '🛠️', color: '#ef4444', glb: 'foundry', at: [7, -13], hint: 'Write and fix code' },
  { id: 'missions', label: 'Missions', emoji: '🎯', color: '#f97316', glb: 'swarm', at: [21, -11], hint: 'What your RUDY bots are working on' },
  { id: 'files', label: 'Library', emoji: '📚', color: '#eab308', glb: 'library', at: [-22, 3], hint: 'Find a file and ask about it' },
  { id: 'crew', label: 'Model HQ', emoji: '🤖', color: '#14b8a6', glb: 'modelhq', at: [22, 3], hint: 'Your AI crew and your PC power' },
  { id: 'phone', label: 'Radio Tower', emoji: '📱', color: '#ec4899', glb: 'scout', at: [-14, 14], hint: 'Text RUDY from your phone' },
  { id: 'settings', label: 'Settings', emoji: '⚙️', color: '#64748b', glb: 'helpdesk', at: [14, 14], hint: 'How RUDY behaves' },
];

export const building = (id: BuildingId) => BUILDINGS.find((b) => b.id === id)!;
