import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { splitBubbles, typingDelay } from './chat-bubbles';

// A reply shown as texting: short bubbles landing one after another behind a typing indicator.
// Already-shown replies (keyed by id) render instantly, so closing and reopening the chat never replays them.

const shown = new Map<string, string>();
export const prefersReducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export type Say = { lines: string[]; typing: boolean };

export function ReplyBubbles({ id, text, icon, onSay }: { id: string; text: string; icon: ReactNode; onSay?: (s: Say) => void }) {
  const bubbles = useMemo(() => splitBubbles(text), [text]);
  const instant = shown.get(id) === text || prefersReducedMotion();
  const [count, setCount] = useState(instant ? bubbles.length : 0);
  const typing = count < bubbles.length;
  useEffect(() => {
    if (count >= bubbles.length) { shown.set(id, text); return; }
    const t = window.setTimeout(() => setCount((c) => c + 1), typingDelay(bubbles[count]));
    return () => window.clearTimeout(t);
  }, [count, bubbles, id, text]);
  useEffect(() => { onSay?.({ lines: bubbles.slice(0, count), typing }); }, [count, typing, text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="flex items-end gap-2">
      {icon}
      <div className="mr-6 flex min-w-0 flex-col items-start gap-1">
        {bubbles.slice(0, count).map((b, i) => (
          <p key={i} className="rudy-pop rounded-2xl rounded-bl-sm border border-[#8a9a5b]/35 bg-[#26301c]/95 px-3 py-2 text-white">{b}</p>
        ))}
        {typing && (
          <p aria-label="RUDY is typing" role="status" className="flex items-center gap-1 rounded-2xl rounded-bl-sm border border-[#8a9a5b]/35 bg-[#26301c]/95 px-3 py-3">
            {[0, 1, 2].map((d) => <span key={d} className="rudy-typing size-1.5 rounded-full bg-[#ffb547]" style={{ animationDelay: `${d * 140}ms` }} />)}
          </p>
        )}
      </div>
    </div>
  );
}
