import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../Chat/ChatArea', () => ({ ChatArea: () => <p>chat area</p> }));
import { JarvisDock } from './JarvisPanels';
import { JarvisGlassPanel } from './JarvisGlassPanel';

describe('Jarvis glass panels', () => {
  it('lists chat, connectors, status and memory entry points', () => {
    const html = renderToStaticMarkup(<JarvisDock />);
    for (const label of ['Jarvis chat', 'Connectors', 'Status', 'Memory']) expect(html).toContain(label);
    expect(html).not.toContain('role="dialog"');
  });
  it('wraps content in a frosted dialog', () => {
    const html = renderToStaticMarkup(<JarvisGlassPanel title="Status" onClose={() => {}}><p>x</p></JarvisGlassPanel>);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('backdrop-blur');
    expect(html).toContain('Close Status');
  });
});
