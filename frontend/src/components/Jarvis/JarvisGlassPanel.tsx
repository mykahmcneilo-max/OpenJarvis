import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/** Frosted-glass panel, same look as the RUDY Ask widget: translucent over the world, blurred. */
export const glassSurface =
  'border border-white/35 bg-[#0b1726]/70 text-white shadow-[0_20px_60px_rgba(0,0,0,0.35)] backdrop-blur-2xl';
export const glassMuted = 'text-sm text-white/70';
export const glassControl =
  'cursor-pointer rounded-lg border border-white/30 px-3 py-1.5 text-sm hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-[#ffd76a]';

export function JarvisGlassPanel({ title, onClose, children, wide = false }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const dialog = (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/30 p-4" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section role="dialog" aria-label={title}
        className={`${glassSurface} flex max-h-[85vh] w-full flex-col overflow-hidden rounded-[28px] ${wide ? 'max-w-5xl' : 'max-w-2xl'}`}>
        <header className="flex items-center justify-between border-b border-white/20 px-5 py-3">
          <h2 className="text-base font-semibold tracking-wide">{title}</h2>
          <button type="button" aria-label={`Close ${title}`} onClick={onClose} className={`${glassControl} !p-1.5`}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </section>
    </div>
  );
  // Portal to <body>: the immersive 3D world is a fixed z-9999 layer and its blurred menu would trap a fixed child.
  return typeof document === 'undefined' ? dialog : createPortal(dialog, document.body);
}
