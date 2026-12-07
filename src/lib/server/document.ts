import { extractText, getDocumentProxy, renderPageAsImage } from "unpdf";
import { z } from "zod";
import { LlmError, MODELS, plainText, structured, type Usage } from "./llm";
import { pool } from "./pool";
import { citePage, joinPages, type SourcePage } from "../cite";
import { compactKey } from "../normalize";

/*
 * Long circulars, page by page.
 *
 * 1. Split: pdf.js (through unpdf) opens the PDF and gives each page's own text layer.
 * 2. Read every page: each page is rendered to an image and DeepSeek V4.1 Flash transcribes it, because real
 *    circulars are often slide decks whose tables are pictures with no selectable text.
 * 3. Find the schemes: the pages are read in overlapping windows of 6, and the model lists every scheme that
 *    starts in the window, with its page range and the exact words of its heading.
 * 4. Keep only what can be cited: code looks for each heading on the pages it claims. A scheme whose heading is
 *    not on those pages is rejected and shown as rejected, never used.
 * Reading one scheme's rules then happens on that scheme's pages only (see analyzeScheme in circular.ts).
 */

export const MAX_PAGES = 120;
const WINDOW = 6;
const STEP = 5;

export interface DocPage extends SourcePage {
  layerText: string;
  transcribed: boolean;
}

export const SCHEME_KINDS = ["percent", "per_unit", "quantity_slab", "value_slab", "growth_slab", "free_goods", "gift_or_trip", "price_list", "other"] as const;

export interface SchemeEntry {
  id: string;
  title: string;
  firstPage: number;
  lastPage: number;
  headingPage: number; // page where code found the heading quote
  headingQuote: string;
  category: string;
  kind: (typeof SCHEME_KINDS)[number];
  summary: string;
  calculable: boolean;
}

export interface RejectedScheme {
  title: string;
  pages: string;
  reason: string;
}

export interface DocumentAnalysis {
  mode: "document";
  name: string;
  pageCount: number;
  pages: DocPage[];
  schemes: SchemeEntry[];
  rejected: RejectedScheme[];
  usage: Usage[];
}

export type Progress = { stage: "pages" | "schemes"; done: number; total: number };

const PAGE_SYSTEM = `You transcribe one page of a trade-scheme circular. Many pages are presentation slides.
Write out everything readable on the page, in reading order: titles, headings, bullet points, notes, footnotes and every table.
Write each table row on its own line with the cells separated by " | ", header row first. Repeat a merged cell's text on each row it covers.
Copy every number, percentage, unit, date, product name and symbol exactly as printed.
Do not add, explain, translate, summarise or correct anything. Write [unreadable] for anything you cannot read.
Output only the transcription.`;

const INDEX_SYSTEM = `You list the schemes in part of a trade-scheme circular. The text is split into pages, each starting with a line like "=== Page 7 ===".
A scheme is any benefit a distributor, retailer or channel partner can earn: a credit note or discount percentage, rupees per piece or unit, a quantity or value slab, a growth incentive, free goods (such as "27 + 3 pcs"), gifts or trips, state-specific rates, a price drop. List price or landing-price tables too, as kind "price_list", so nothing is hidden.
Rules:
- List each scheme that STARTS on the pages you are given, once. One slide often holds several schemes; list each separately.
- Slab rows (different quantity or value tiers of the same benefit, such as "20-49 pcs Rs 50, 50+ pcs Rs 100") are ONE scheme with slabs. Never list a slab row as its own scheme.
- A price or landing-price table is ONE entry of kind price_list for the whole table. Never list its products or models one by one.
- Split rows into separate schemes only when a table or list gives different products or product groups their own separate rate (for example "EWA 4.5% / Wires 1.5% / BCP 2%"). Title each one with the slide title and that row's product, for example "Reo Range - Flat REO BCP All Ranges".
- When one table pays both money (a credit note or percentage) and gifts or trips, list the money part and the gift part as two schemes.
- When the same scheme is printed separately for different states or regions, list each state or region once.
- A typical slide holds one to six schemes. If you are about to list more than eight for one page, you are splitting too finely.
- firstPage and lastPage come from the page markers. A scheme continues onto the next page only when that page carries on the same scheme (for example its terms and conditions).
- headingQuote: copy the exact words, character for character, from the scheme's first page that name or state it (a heading or the first line of the benefit). Never paraphrase.
- summary: one line with the benefit and its numbers exactly as printed.
- calculable: true only if the benefit can be worked out from an item-wise sales register (a percentage, rupees per unit, or slabs on quantity or value). false for gifts, trips, price lists, price drops and display payments.
- Do not invent schemes. If the pages hold no scheme (a title slide, a divider), return an empty list.`;

const IndexSchema = z.object({
  schemes: z.array(
    z.object({
      title: z.string().describe("The scheme's name as printed, or a short name made only of printed words."),
      firstPage: z.number(),
      lastPage: z.number(),
      headingQuote: z.string().describe("Exact words from the scheme's first page that name or state it."),
      category: z.string().describe("Product group, such as Consumer Lighting, Wires or Fans."),
      kind: z.enum(SCHEME_KINDS),
      summary: z.string(),
      calculable: z.boolean(),
    }),
  ),
});

async function openPdf(bytes: Uint8Array) {
  try {
    return await getDocumentProxy(new Uint8Array(bytes));
  } catch {
    throw new LlmError("This PDF could not be opened. It may be damaged or password-protected.", 422);
  }
}

/** Page count and each page's own text layer, without any model call. */
export async function pdfLayers(bytes: Uint8Array): Promise<string[]> {
  const pdf = await openPdf(bytes);
  const { text } = await extractText(pdf, { mergePages: false });
  return (text as string[]).map((t) => t.trim());
}

/** A PDF needs page-by-page reading when it is long or when a page carries little selectable text. */
export function needsPageReading(layers: string[]): boolean {
  if (layers.length > 2) return true;
  return layers.some((t) => t.replace(/\s+/g, "").length < 200);
}

export async function readPages(bytes: Uint8Array, onProgress?: (p: Progress) => void): Promise<{ pages: DocPage[]; usage: Usage[] }> {
  const pdf = await openPdf(bytes);
  const total = pdf.numPages;
  if (total > MAX_PAGES) throw new LlmError(`This PDF has ${total} pages. ClaimBack reads up to ${MAX_PAGES} pages at a time; split it first.`, 413);
  const { text } = await extractText(pdf, { mergePages: false });
  const layers = (text as string[]).map((t) => t.trim());
  const usage: Usage[] = [];
  let done = 0;
  const pages = await pool(
    Array.from({ length: total }, (_, i) => i + 1),
    10,
    async (n): Promise<DocPage> => {
      let page: DocPage;
      try {
        const image = await renderPageAsImage(pdf, n, { canvasImport: () => import("@napi-rs/canvas"), scale: 1.5, format: "jpeg", quality: 0.8 });
        const t = await plainText({
          step: `read page ${n}`,
          model: MODELS.transcriber,
          system: PAGE_SYSTEM,
          effort: "off",
          content: [
            { type: "image", mediaType: "image/jpeg", base64: Buffer.from(image as Uint8Array).toString("base64") },
            { type: "text", text: `Transcribe page ${n}.` },
          ],
        });
        usage.push(t.usage);
        page = { n, text: t.text || layers[n - 1], layerText: layers[n - 1], transcribed: !!t.text };
      } catch {
        // A page the vision model could not read falls back to the PDF's own text, and says so.
        page = { n, text: layers[n - 1], layerText: layers[n - 1], transcribed: false };
      }
      done += 1;
      onProgress?.({ stage: "pages", done, total });
      return page;
    },
  );
  return { pages, usage };
}

export async function findSchemes(pages: DocPage[], onProgress?: (p: Progress) => void): Promise<{ schemes: SchemeEntry[]; rejected: RejectedScheme[]; usage: Usage[] }> {
  const windows: DocPage[][] = [];
  for (let i = 0; i < pages.length; i += STEP) {
    windows.push(pages.slice(i, i + WINDOW));
    if (i + WINDOW >= pages.length) break;
  }
  const usage: Usage[] = [];
  let done = 0;
  const found = await pool(windows, 8, async (win) => {
    const lo = win[0].n;
    const hi = win[win.length - 1].n;
    // The overlap page belongs to the next window as a starting page, unless this is the last window.
    const startsUpTo = win === windows[windows.length - 1] ? hi : Math.min(hi, lo + STEP - 1);
    const r = await structured({
      step: `find schemes on pages ${lo}-${hi}`,
      model: MODELS.second,
      system: INDEX_SYSTEM,
      content: `${joinPages(win)}\n\nList the schemes that start on pages ${lo} to ${startsUpTo}. Page ${hi} is given only so you can see where a scheme ends.`,
      schema: IndexSchema,
      effort: "off",
      format: "json",
    });
    usage.push(r.usage);
    done += 1;
    onProgress?.({ stage: "schemes", done, total: windows.length });
    return r.data.schemes.map((s) => ({ ...s, lo, hi, startsUpTo }));
  });

  const schemes: SchemeEntry[] = [];
  const rejected: RejectedScheme[] = [];
  for (const s of found.flat()) {
    const first = Math.max(1, Math.round(s.firstPage));
    const last = Math.min(pages.length, Math.max(first, Math.round(s.lastPage)));
    const span = pages.filter((p) => p.n >= first && p.n <= last);
    const headingPage = citePage(s.headingQuote, span);
    if (first < s.lo || first > s.startsUpTo) continue; // outside the pages this window was asked about
    if (headingPage === null) {
      rejected.push({ title: s.title, pages: first === last ? `p. ${first}` : `pp. ${first}-${last}`, reason: "Its heading is not on the pages it was said to be on." });
      continue;
    }
    const key = compactKey(s.title);
    const twin = schemes.find((x) => compactKey(x.title) === key && x.firstPage <= last + 1 && first <= x.lastPage + 1);
    if (twin) {
      twin.firstPage = Math.min(twin.firstPage, first);
      twin.lastPage = Math.max(twin.lastPage, last);
      continue;
    }
    schemes.push({
      id: "",
      title: s.title,
      firstPage: first,
      lastPage: last,
      headingPage,
      headingQuote: s.headingQuote,
      category: s.category,
      kind: s.kind,
      summary: s.summary,
      calculable: s.calculable && s.kind !== "price_list" && s.kind !== "gift_or_trip",
    });
  }
  schemes.sort((a, b) => a.firstPage - b.firstPage || a.title.localeCompare(b.title));
  schemes.forEach((s, i) => (s.id = `S${String(i + 1).padStart(2, "0")}`));
  return { schemes, rejected, usage };
}

export async function analyzeDocument(name: string, bytes: Uint8Array, onProgress?: (p: Progress) => void): Promise<DocumentAnalysis> {
  const { pages, usage: pageUsage } = await readPages(bytes, onProgress);
  if (pages.every((p) => p.text.replace(/\s+/g, "").length < 20))
    throw new LlmError("No readable text was found on any page of this PDF.", 422);
  const { schemes, rejected, usage } = await findSchemes(pages, onProgress);
  return { mode: "document", name, pageCount: pages.length, pages, schemes, rejected, usage: [...pageUsage, ...usage] };
}
