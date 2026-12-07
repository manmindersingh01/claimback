import { quoteFound } from "./normalize";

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
  const re = /(\d+(?:,\d+)*(?:\.\d+)?|\.\d+)\s*(crores?|cr\b|lakhs?|lacs?|lac\b|l\b|k\b)?/gi;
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
