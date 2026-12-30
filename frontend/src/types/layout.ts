export interface IconDefinition {
  key: string;
  component: React.ComponentType<any>;
}

/**
 * Mapping of icon keys to their React components.
 */
export const ICON_MAP: Record<string, IconDefinition> = {
  Intelligence: {
    key: 'Intelligence',
    component: (props) => <svg {...props} width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor"/></svg>,
  },
  Settings: {
    key: 'Settings',
    component: (props) => <svg {...props} width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" fill="currentColor"/><circle cx="6" cy="6" r="2" fill="currentColor"/><circle cx="18" cy="6" r="2" fill="currentColor"/></svg>,
  },
};

export function useIconMap() {
  return ICON_MAP;
}