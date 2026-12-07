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
    // NFKC, like the quote check: a ligature such as "ﬁ" in a PDF's text matches "fi" in a quote.
    for (const ch of s[i].normalize("NFKC").toLowerCase()) {
      if (isWordChar(ch)) {
        text += ch;
        at.push(i);
      }
    }
  }
  return { text, at };
}

/** Start and end (exclusive) of the quote in the source, or null when it is not there. */
export function quoteRange(quote: string, source: string): [number, number] | null {
  const r = quoteRanges(quote, source, 1)[0];
  return r ? [r[0], r[1]] : null;
}

/** Every place the quote appears in the source, as start and end (exclusive), in order. last is where its last part starts. */
export function quoteRanges(quote: string, source: string, limit = Infinity): [number, number, number][] {
  const parts = quote
    .split(/\.\.\.|…|\n/)
    .map((p) => compact(p).text)
    .filter(Boolean);
  if (parts.length === 0) return [];
  const src = compact(source);
  const out: [number, number, number][] = [];
  for (let first = src.text.indexOf(parts[0]); first >= 0 && out.length < limit; first = src.text.indexOf(parts[0], first + 1)) {
    let from = first + parts[0].length;
    let end = src.at[from - 1] + 1;
    let last = src.at[first];
    let ok = true;
    for (const p of parts.slice(1)) {
      const i = src.text.indexOf(p, from);
      if (i < 0) {
        ok = false;
        break;
      }
      end = src.at[i + p.length - 1] + 1;
      last = src.at[i];
      from = i + p.length;
    }
    if (!ok) break; // later starts cannot complete the quote either
    out.push([src.at[first], end, last]);
  }
  return out;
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
