// Texting-style replies: one long answer becomes several short bubbles (about 1-2 sentences, at most MAX_BUBBLE chars).

export const MAX_BUBBLE = 140;

function sentences(line: string): string[] {
  // A sentence ends only at punctuation followed by a space or the end, so names like school.report_freshness
  // or 3.5 stay in one bubble (user 2026-12-14: replies were split mid-name).
  return line.match(/.+?(?:[.!?]+["')\]]*(?=\s|$)|$)\s*/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
}

/** Hard-wrap a sentence longer than `max` at word boundaries (a single over-long word is cut). */
function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const word of text.split(/\s+/)) {
    if (word.length > max) {
      if (cur) { out.push(cur); cur = ''; }
      for (let i = 0; i < word.length; i += max) out.push(word.slice(i, i + max));
      continue;
    }
    if (cur && cur.length + 1 + word.length > max) { out.push(cur); cur = word; } else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) out.push(cur);
  return out;
}

export function splitBubbles(text: string, max = MAX_BUBBLE): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\n+/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    let cur = ''; let count = 0;
    for (const s of sentences(line)) {
      const parts = s.length > max ? wrap(s, max) : [s];
      for (const p of parts) {
        if (cur && count < 2 && cur.length + 1 + p.length <= max) { cur = `${cur} ${p}`; count++; continue; }
        if (cur) out.push(cur);
        cur = p; count = 1;
      }
    }
    if (cur) out.push(cur);
  }
  return out;
}

/** How long the typing indicator shows before a bubble lands: short, a little longer for longer text. */
export function typingDelay(bubble: string): number {
  return Math.min(1100, 380 + bubble.length * 6);
}
