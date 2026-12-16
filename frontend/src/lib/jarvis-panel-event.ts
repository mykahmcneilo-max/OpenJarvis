/** Opening a Jarvis glass bubble from anywhere (the 3D map's menu sits above the page that hosts the bubbles). */
export const JARVIS_OPEN_EVENT = 'jarvis-open-panel';

export type JarvisPanelId = 'chat' | 'connectors' | 'status' | 'memory'
  | 'settings' | 'agents' | 'logs' | 'datasources' | 'dashboard' | 'missions' | 'intelligence';

let pending: JarvisPanelId | null = null;
let listening = 0;

/** Ask the mounted JarvisDock to open a panel. If none is mounted yet, the dock opens it when it mounts. */
export function openJarvisPanel(id: JarvisPanelId) {
  if (!listening) pending = id;
  window.dispatchEvent(new CustomEvent<JarvisPanelId>(JARVIS_OPEN_EVENT, { detail: id }));
}

/** For JarvisDock: count a listener in or out, and take any panel asked for before it mounted. */
export function dockListening(on: boolean): JarvisPanelId | null {
  listening += on ? 1 : -1;
  const p = on ? pending : null;
  if (on) pending = null;
  return p;
}
