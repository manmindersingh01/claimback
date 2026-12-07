import { quoteFound } from "./normalize";
import { quoteRanges } from "./highlight";

/*
 * Pages and citations. A long circular is handled page by page, and every quote the model gives is
 * pinned by code to the page it appears on. A quote that is on no page is not a citation.
 */

export interface SourcePage {
  n: number; // 1-based page number in the PDF
  text: string; // what the page says: the vision transcription, or the PDF text layer
  layerText?: string; // the PDF's own text layer, when it has one
}

export const pageMarker = (n: number) => `=== Page ${n} ===`;

/** One text with a marker line before each page, the form the models read. */
export function joinPages(pages: SourcePage[]): string {
  return pages.map((p) => `${pageMarker(p.n)}\n${p.text.trim()}`).join("\n\n");
}

/** The page a quote comes from, or null when no page contains it. */
export function citePage(quote: string, pages: SourcePage[]): number | null {
  if (!quote.trim()) return null;
  for (const p of pages) if (quoteFound(quote, p.text) || (p.layerText && quoteFound(quote, p.layerText))) return p.n;
  return null;
}

/** True when the quote appears in the text, or on any of the pages. */
export function quoteInSource(quote: string, text: string, pages?: SourcePage[]): boolean {
  if (quoteFound(quote, text)) return true;
  return !!pages && citePage(quote, pages) !== null;
}

export function pageRange(first: number, last: number): string {
  return first === last ? `p. ${first}` : `pp. ${first}-${last}`;
}

/* ---------- numbers must come from their own quote ---------- */

const MULTIPLIER: Record<string, number> = { crore: 1e7, crores: 1e7, cr: 1e7, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, l: 1e5, k: 1e3 };

/** Every number written in a piece of text, Indian style included: "4.99 Lacs" gives 4.99 and 499000. */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  // ".5" is a number, but the dot in "Rs.4,00,000" or "No.12" ends a word, so it is not a decimal point.
  const re = /(\d+(?:,\d+)*(?:\.\d+)?|(?<![A-Za-z])\.\d+)\s*(crores?|cr\b|lakhs?|lacs?|lac\b|l\b|k\b)?/gi;
  for (const m of text.matchAll(re)) {
    const n = parseFloat(m[1].replace(/,/g, ""));
    if (!Number.isFinite(n)) continue;
    out.push(n);
    const unit = m[2]?.toLowerCase();
    if (unit && MULTIPLIER[unit]) out.push(n * MULTIPLIER[unit]);
  }
  return out;
}

/** True when the number is written in the quote. Counts may be off by one ("more than 2 lakh" can start at 2,00,001). */
export function numberInQuote(value: number, quote: string, offByOne = false): boolean {
  const slack = Math.max(offByOne ? 1 : 0.011, Math.abs(value) * 0.0005);
  return numbersIn(quote).some((n) => Math.abs(n - value) <= slack);
}

/* ---------- which scheme each part of a page belongs to ---------- */

/*
 * A page often holds several schemes. The scheme list gives each scheme's heading and says whether that heading
 * starts the scheme's own block of the page (its own title, table or paragraph) or only marks a part split out of a
 * block it shares with other schemes (one row or column of a shared table, the gift half of a money-and-gift table).
 * Code finds each heading on its page, and the headings that start a block divide the page into parts: from one
 * such heading's line to the next belongs to that scheme, plus every scheme split out of it. Text above a page's
 * first block carries on the schemes that run onto the page from earlier pages, or, if none do, belongs to the page
 * as a whole (titles, shared terms). A heading on a table row (cells split by " | ") starts a block only when it is
 * the table's first row; a row further down a table is a part of that table, never a block of its own.
 * Block headings on the same line (columns side by side) share what follows them.
 * A money value is only kept if the words it quotes are in its own scheme's part or a shared part.
 */

/** Where a scheme starts: its heading, as the scheme list found it and code checked it. */
export interface SchemeStart {
  key: string; // the scheme's id
  title: string;
  page: number; // the page its heading is on
  lastPage: number; // the last page the scheme runs to
  quote: string; // its heading, word for word
  ownBlock: boolean; // the heading starts the scheme's own block, rather than a part of a shared one
  summary?: string; // what the scheme list says the scheme pays
}

/** A stretch of one page and the schemes it belongs to. No owners means it belongs to the page as a whole. */
export interface PageSection {
  page: number;
  start: number;
  end: number; // exclusive
  owners: string[];
  heading: boolean; // starts at a block heading, rather than being the text above a page's first block
}

/** The scheme being read, and how its pages divide between it and the other schemes on them. */
export interface SchemeScope {
  self: string;
  sections: PageSection[];
  titles: Record<string, string>;
}

const lineStart = (text: string, at: number) => text.lastIndexOf("\n", at - 1) + 1;
const lineAt = (text: string, at: number) => {
  const end = text.indexOf("\n", at);
  return text.slice(lineStart(text, at), end < 0 ? text.length : end);
};
const isTableRow = (line: string) => /\S\s*\|\s*\S/.test(line) || /^\s*\|/.test(line);

/** True when the line starting at `at` is a table row and the line above it (skipping blank lines) is not. */
function firstTableRow(text: string, at: number): boolean {
  const above = text.slice(0, at).split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "";
  return !isTableRow(above);
}

/** Where a heading sits: its first place that starts a line (after any numbering or bullet), else its first place. */
function headingRange(quote: string, text: string): [number, number] | null {
  const all = quoteRanges(quote, text);
  const atLineStart = all.find(([start]) => !/\p{L}/u.test(text.slice(lineStart(text, start), start)));
  const r = atLineStart ?? all[0];
  return r ? [r[0], r[1]] : null;
}

export function pageSections(pages: SourcePage[], starts: SchemeStart[]): PageSection[] {
  const out: PageSection[] = [];
  for (const p of pages) {
    const blocks: { at: number; owners: string[] }[] = [];
    const parts: { at: number; key: string }[] = [];
    let unplaced = false;
    for (const s of starts) {
      if (s.page !== p.n) continue;
      const r = headingRange(s.quote, p.text);
      if (!r) {
        unplaced = true; // found only in the PDF's text layer, so it cannot be placed on the page copy
        continue;
      }
      const at = lineStart(p.text, r[0]);
      if (!s.ownBlock || (isTableRow(lineAt(p.text, r[0])) && !firstTableRow(p.text, at))) {
        parts.push({ at, key: s.key });
        continue;
      }
      const b = blocks.find((x) => x.at === at);
      if (b) b.owners.push(s.key);
      else blocks.push({ at, owners: [s.key] });
    }
    // A page whose headings cannot all be placed is not divided at all: no value on it is rejected for its place.
    if (unplaced) {
      out.push({ page: p.n, start: 0, end: p.text.length, owners: [], heading: false });
      continue;
    }
    blocks.sort((a, b) => a.at - b.at);
    const carried = starts.filter((s) => s.page < p.n && s.lastPage >= p.n).map((s) => s.key);
    const firstAt = blocks[0]?.at ?? p.text.length;
    const sections: PageSection[] = [];
    if (firstAt > 0 || blocks.length === 0) sections.push({ page: p.n, start: 0, end: firstAt, owners: carried, heading: false });
    blocks.forEach((b, i) => sections.push({ page: p.n, start: b.at, end: blocks[i + 1]?.at ?? p.text.length, owners: b.owners, heading: true }));
    // A scheme split out of a block shares that block, so it may quote anything in it.
    for (const x of parts) {
      const sec = sections.find((s) => x.at >= s.start && x.at < Math.max(s.end, s.start + 1));
      if (sec && sec.owners.length > 0 && !sec.owners.includes(x.key)) sec.owners.push(x.key);
    }
    out.push(...sections);
  }
  return out;
}

/**
 * When every place a quote's value could come from lies in other schemes' parts: the first such page and its owners.
 * A quote in several parts (a column heading, then the row) is placed by its last part, where the value is, and
 * every place that part appears counts, on any of the pages.
 */
export function foreignPart(quote: string, pages: SourcePage[], scope: SchemeScope): { page: number; owners: string[] } | null {
  const last = quote
    .split(/\.\.\.|…|\n/)
    .filter((x) => /[\p{L}\p{N}]/u.test(x))
    .pop();
  if (!last) return null;
  let foreign: { page: number; owners: string[] } | null = null;
  for (const p of pages) {
    for (const [at] of quoteRanges(last, p.text)) {
      const sec = scope.sections.find((s) => s.page === p.n && at >= s.start && at < s.end);
      if (!sec || sec.owners.length === 0 || sec.owners.includes(scope.self)) return null;
      foreign ??= { page: p.n, owners: sec.owners };
    }
  }
  return foreign;
}

/** The pages as the readers see them: page markers, plus a line wherever a scheme's part begins, naming whose it is. */
export function joinPagesWithSections(pages: SourcePage[], scope: SchemeScope): string {
  const name = (keys: string[]) => keys.map((k) => `"${scope.titles[k] ?? k}"`).join(", ");
  const mark = (owners: string[], carried: boolean) => {
    const mine = owners.includes(scope.self);
    const others = owners.filter((k) => k !== scope.self);
    if (carried) return mine ? "" : `=== This part carries on ${name(others)}, not the scheme you are reading ===`;
    if (mine && others.length === 0) return `=== The scheme you are reading starts here: ${name([scope.self])} ===`;
    if (mine) return `=== This part is shared by ${name(owners)}. Read only what belongs to ${name([scope.self])} ===`;
    return `=== Another scheme starts here: ${name(others)}. It is not the scheme you are reading ===`;
  };
  return pages
    .map((p) => {
      const parts = scope.sections.filter((s) => s.page === p.n).sort((a, b) => a.start - b.start);
      const body = parts
        .map((s) => {
          const label = s.owners.length ? mark(s.owners, !s.heading) : "";
          const text = p.text.slice(s.start, s.end).replace(/^\n+|\n+$/g, "");
          return label ? `${label}\n${text}` : text;
        })
        .filter(Boolean)
        .join("\n");
      return `${pageMarker(p.n)}\n${(parts.length ? body : p.text).trim()}`;
    })
    .join("\n\n");
}
