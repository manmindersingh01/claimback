/*
 * Finds where a quote sits in the source text, so the review screen can highlight it.
 * Matching ignores spacing, punctuation and case, exactly like the quote check in normalize.ts,
 * and maps the match back to positions in the original text.
 */

const isWordChar = (ch: string) => /[\p{L}\p{N}]/u.test(ch);

function compact(s: string): { text: string; at: number[] } {
  let text = "";
  const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (isWordChar(ch)) {
      text += ch.toLowerCase();
      at.push(i);
    }
  }
  return { text, at };
}

/** Start and end (exclusive) of the quote in the source, or null when it is not there. */
export function quoteRange(quote: string, source: string): [number, number] | null {
  const parts = quote
    .split(/\.\.\.|…/)
    .map((p) => compact(p).text)
    .filter(Boolean);
  if (parts.length === 0) return null;
  const src = compact(source);
  let from = 0;
  let start = -1;
  let end = -1;
  for (const p of parts) {
    const i = src.text.indexOf(p, from);
    if (i < 0) return null;
    if (start < 0) start = src.at[i];
    end = src.at[i + p.length - 1] + 1;
    from = i + p.length;
  }
  return [start, end];
}

export interface Mark {
  id: string;
  start: number;
  end: number;
}

/** Splits the source into plain and highlighted pieces. Overlapping marks keep every id that covers the piece. */
export function segments(source: string, marks: Mark[]): { text: string; ids: string[] }[] {
  const cuts = new Set<number>([0, source.length]);
  for (const m of marks) {
    cuts.add(m.start);
    cuts.add(m.end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  const out: { text: string; ids: string[] }[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    if (a === b) continue;
    out.push({ text: source.slice(a, b), ids: marks.filter((m) => m.start <= a && m.end >= b).map((m) => m.id) });
  }
  return out;
}
