/** Opening a Jarvis glass bubble from anywhere (the 3D map's menu sits above the page that hosts the bubbles). */
export const JARVIS_OPEN_EVENT = 'jarvis-open-panel';

export type JarvisPanelId = 'chat' | 'connectors' | 'status' | 'memory'
  | 'settings' | 'agents' | 'logs' | 'datasources' | 'dashboard' | 'missions' | 'intelligence';

/** Ask the mounted JarvisDock to open a panel. */
export function openJarvisPanel(id: JarvisPanelId) {
  window.dispatchEvent(new CustomEvent<JarvisPanelId>(JARVIS_OPEN_EVENT, { detail: id }));
}
