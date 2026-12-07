import { extractText, getDocumentProxy } from "unpdf";
import { LlmError, MODELS, plainText, structured, type Usage } from "./llm";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "../limits";
import { SchemeReadingModelSchema, toReading, type SchemeReading } from "../types";
import { checkExamples, checkQuotes, compareReadings, enforceCitations, type Disagreement, type ExampleCheck, type FieldCheck, type RejectedField } from "../rule";
import { joinPages, joinPagesWithSections, pageSections, type SchemeScope, type SchemeStart, type SourcePage } from "../cite";
import { findSchemes, type DocPage, type DocumentAnalysis } from "./document";

/*
 * Reading a circular:
 *   1. get its text (PDF text layer, or a transcription for images and scanned PDFs),
 *   2. list the schemes in it; when there are several, the person picks one and only that scheme is read
 *      (long and scanned PDFs are read page by page first, in document.ts),
 *   3. two different models fill the rule card independently,
 *   4. code checks every quote against the text, compares the two readings field by field,
 *      and recomputes the circular's own worked examples.
 * The person then approves the card; nothing is calculated before that.
 */

export const MAX_TEXT_CHARS = 80_000; // what one reading may be given: a short circular, or one scheme's pages
export type SourceKind = "pdf" | "image" | "text";
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;

export interface CircularAnalysis {
  mode: "single";
  source: { kind: SourceKind; transcribed: boolean; text: string; name: string; pages?: SourcePage[] };
  // For a scheme read out of a list: what the list says it pays, and what it says the schemes sharing its pages pay.
  scheme?: { id: string; title: string; firstPage: number; lastPage: number; summary?: string; neighbours?: { title: string; summary: string }[] };
  primary: SchemeReading; // after uncited values were removed
  second: SchemeReading | null; // the same, for the second reading
  secondError: string | null;
  quoteChecks: FieldCheck[];
  rejected: RejectedField[]; // values the first reading gave that could not be cited, so are not used
  disagreements: Disagreement[];
  examples: ExampleCheck[];
  usage: Usage[];
}

const READ_SYSTEM = `You read trade-scheme circulars for ClaimBack, a tool that checks distributors' scheme claims.
A circular is a notice an Indian consumer-goods company sends its distributors about a sales promotion (a "scheme"): which products, which dates, which outlets, what the retailer gets, and how the distributor claims it back. Circulars arrive as letters, emails or WhatsApp messages, sometimes in Hinglish.

Fill the rule card from the circular.

Rules:
1. Copy, never infer. Every value must be stated in the circular. In each quote field, copy the exact words from the circular that state the value, character for character, keeping the original spelling, numbers and punctuation. You may shorten a long sentence to the part that states the value, but never paraphrase or translate. For a value in a table, quote the row that holds it; if its meaning comes from a column heading, put the heading on one line and the row on the next, each copied exactly. When the cells you need are not next to each other in the row, copy them as separate parts joined by " ... ", in their order (for example "Tier 2 | 40 pcs ... Rs. 75/-").
2. Never guess. If something the calculation needs is missing, unclear or contradicted, leave it null or empty with an empty quote and add a short question in questions that a distributor's accountant could answer. Examples: a date without its month or year ("valid this month"); slabs counted in cases when the case size is not given; two parts of the circular giving different dates; a percentage whose base is unclear.
3. Write dates as YYYY-MM-DD. Take the year only from the circular itself.
4. Slabs: "5 to 9 cases" is min 5, max 9. "10 cases and above" is min 10, max null. A benefit with no quantity threshold is one slab with min 0 and max null. "Buy 12 get 1 free" is free_units with benefitValue 1 and perEvery 12. "Rs 4 per unit" is per_unit and "Rs 15 per case" is per_case, even when the circular calls it a flat discount; flat is only a fixed amount paid once per line, invoice or retailer. Percentages apply to the value before GST; if the circular puts them on any other base, add a question.
5. basis is how the quantity for a slab is counted: invoice_line (each product line on its own), invoice (all scheme products on one invoice or bill added together) or retailer_period (each retailer's total over the scheme period, like a monthly target).
6. Products: list product codes if the circular gives them. In includeNames and excludeNames write one entry per pack size, as product name plus pack size without the brand, the way it would appear on an invoice (for example "Body Lotion 200ml"). Use allProducts only when the circular covers the brand's entire range. For outlets, "all outlets" or "all retail outlets" is no limit: leave channels empty.
7. Put only the proofs and documents the claim must include (photo proof, signed invoice copies, app uploads) in conditions. Outlet, product and date limits belong in their own fields, never in conditions. Put any part of the benefit this rule card cannot express in unsupported: payments for display or visibility, combo or bundle offers that need different products bought together, incremental slabs, price-drop compensation, damage or expiry claims.
8. If the circular gives a worked example or illustration of the benefit, copy its numbers into workedExamples.
9. If the document is not a trade scheme (for example a price list, a greeting or a policy notice), set isScheme to false, say what it is in notSchemeReason, and leave the other fields empty or null.
10. If the text holds more than one scheme and you were not told which one to read, fill the card for the first one and add a question saying the others were not read.`;

const TRANSCRIBE_SYSTEM = `Transcribe the document exactly as written: every word, number, date, product name and emoji, in the original language and spelling. Keep line breaks. Write each table row on its own line with cells separated by " | ". Do not add, correct, translate, summarise or explain anything. Write [unreadable] for any part you cannot read. Output only the transcription.`;

export async function circularText(
  input: { name: string; type: string; bytes: Uint8Array } | { pasted: string },
): Promise<{ text: string; kind: "pdf" | "image" | "text"; transcribed: boolean; name: string; usage: Usage[] }> {
  if ("pasted" in input) return { text: input.pasted.trim(), kind: "text", transcribed: false, name: "Pasted text", usage: [] };
  const { name, type, bytes } = input;
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new LlmError(`That file is larger than ${MAX_UPLOAD_MB} MB. Upload a smaller copy.`, 413);
  const lower = name.toLowerCase();

  if (type === "application/pdf" || lower.endsWith(".pdf")) {
    let text = "";
    try {
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      text = (await extractText(pdf, { mergePages: true })).text.trim();
    } catch {
      throw new LlmError("This PDF could not be opened. It may be damaged or password-protected.", 422);
    }
    if (text.replace(/\s+/g, "").length >= 40) return { text, kind: "pdf", transcribed: false, name, usage: [] };
    throw new LlmError("This PDF is a scan with no text in it. Upload a photo or screenshot of the page instead, or paste the text.", 422);
  }

  const imageType = IMAGE_TYPES.find((t) => t === type) ?? (lower.match(/\.(png|jpe?g|webp|gif)$/) ? (`image/${lower.endsWith(".jpg") ? "jpeg" : lower.split(".").pop()}` as (typeof IMAGE_TYPES)[number]) : null);
  if (imageType) {
    const t = await plainText({
      step: "transcribe image",
      model: MODELS.transcriber,
      system: TRANSCRIBE_SYSTEM,
      content: [
        { type: "image", mediaType: imageType, base64: Buffer.from(bytes).toString("base64") },
        { type: "text", text: "Transcribe this image." },
      ],
    });
    return { text: t.text, kind: "image", transcribed: true, name, usage: [t.usage] };
  }

  if (type.startsWith("text/") || /\.(txt|md|eml|csv)$/.test(lower)) {
    return { text: new TextDecoder().decode(bytes).trim(), kind: "text", transcribed: false, name, usage: [] };
  }
  throw new LlmError("Upload the circular as a PDF, an image (PNG or JPG), or a text file, or paste its text.", 415);
}

export async function analyzeCircular(
  input: { name: string; type: string; bytes: Uint8Array } | { pasted: string },
): Promise<CircularAnalysis> {
  const src = await circularText(input);
  if (src.text.replace(/\s+/g, "").length < 20)
    throw new LlmError("There is almost no readable text in this circular. Check the file or paste the text.", 422);
  if (src.text.length > MAX_TEXT_CHARS) throw new LlmError("This document is too long to read as one circular. Upload it as a PDF, or just the scheme notice.", 413);
  const r = await readAndCheck(`<circular>\n${src.text}\n</circular>`, src.text);
  return { mode: "single", source: { kind: src.kind, transcribed: src.transcribed, text: src.text, name: src.name }, ...r, usage: [...src.usage, ...r.usage] };
}

/**
 * A short circular (a page or two of PDF text, a photo, pasted text). It is read as one circular, and at the same
 * time the schemes in it are listed. If it turns out to hold several schemes, the list is returned instead, so the
 * person picks one, exactly as for a long PDF. Both run at once, so a one-scheme circular takes no longer.
 */
export async function analyzeShort(
  input: { name: string; type: string; bytes: Uint8Array } | { pasted: string },
  layers?: string[],
): Promise<CircularAnalysis | DocumentAnalysis> {
  const src = await circularText(input);
  if (src.text.replace(/\s+/g, "").length < 20)
    throw new LlmError("There is almost no readable text in this circular. Check the file or paste the text.", 422);
  if (src.text.length > MAX_TEXT_CHARS) throw new LlmError("This document is too long to read as one circular. Upload it as a PDF, or just the scheme notice.", 413);
  const pages: DocPage[] =
    src.kind === "pdf" && layers?.length
      ? layers.map((t, i) => ({ n: i + 1, text: t, layerText: t, transcribed: false }))
      : [{ n: 1, text: src.text, layerText: "", transcribed: src.transcribed }];
  const [list, reading] = await Promise.allSettled([
    findSchemes(pages),
    readAndCheck(`<circular>\n${src.text}\n</circular>`, src.text, src.kind === "pdf" ? pages : undefined),
  ]);
  const listUsage = list.status === "fulfilled" ? list.value.usage : [];
  if (list.status === "fulfilled" && list.value.schemes.length >= 2) {
    const readUsage = reading.status === "fulfilled" ? reading.value.usage : [];
    return { mode: "document", kind: src.kind, name: src.name, pageCount: pages.length, pages, schemes: list.value.schemes, rejected: list.value.rejected, usage: [...src.usage, ...listUsage, ...readUsage] };
  }
  if (reading.status === "rejected") throw reading.reason;
  const r = reading.value;
  return { mode: "single", source: { kind: src.kind, transcribed: src.transcribed, text: src.text, name: src.name }, ...r, usage: [...src.usage, ...r.usage, ...listUsage] };
}

/**
 * Reads one scheme out of a circular that holds several, using only that scheme's pages. Every quote gets its page.
 * starts are the headings of every listed scheme on those pages: they divide the pages into each scheme's part, the
 * readers are shown where each part begins, and a money value quoted from another scheme's part is rejected.
 */
export async function analyzeScheme(input: {
  name: string;
  kind?: SourceKind;
  pages: SourcePage[];
  scheme: { id: string; title: string; firstPage: number; lastPage: number; summary?: string };
  starts?: SchemeStart[];
  transcribed: boolean;
}): Promise<CircularAnalysis> {
  const { scheme } = input;
  const pages = input.pages.filter((p) => p.n >= scheme.firstPage && p.n <= scheme.lastPage).sort((a, b) => a.n - b.n);
  if (pages.length === 0) throw new LlmError("Those pages are not in the document.", 400);
  const text = joinPages(pages);
  if (text.length > MAX_TEXT_CHARS) throw new LlmError("This scheme's pages hold too much text to read at once. Split the PDF so the scheme's pages are on their own.", 413);
  const starts = (input.starts ?? []).filter((s) => s.lastPage >= scheme.firstPage && s.page <= scheme.lastPage);
  const others = starts.some((s) => s.key !== scheme.id);
  const scope: SchemeScope | undefined = others
    ? { self: scheme.id, sections: pageSections(pages, starts), titles: Object.fromEntries(starts.map((s) => [s.key, s.title])) }
    : undefined;
  const where = scheme.firstPage === scheme.lastPage ? `page ${scheme.firstPage}` : `pages ${scheme.firstPage} to ${scheme.lastPage}`;
  const content = scope
    ? `<circular>\n${joinPagesWithSections(pages, scope)}\n</circular>\n\nThese pages hold several schemes. Fill the rule card only for the scheme titled "${scheme.title}" on ${where}. Lines like "=== Another scheme starts here ... ===" were added by ClaimBack to show where each scheme's part of a page begins; they are not part of the circular, so never quote them. Take slabs, rates, caps and products only from the part of "${scheme.title}", or from text that plainly applies to every scheme on the page (page titles, shared dates and terms). Never use the rates or slabs of another scheme, even when they sit next to it. If its own rate or slabs are not written in its part, leave slabs empty and ask.`
    : `<circular>\n${text}\n</circular>\n\nThis may be part of a longer circular. Fill the rule card only for the scheme titled "${scheme.title}" on ${where}. Ignore any other scheme on these pages; they are read separately.`;
  const r = await readAndCheck(content, text, pages, scope);
  const kind = input.kind ?? "pdf";
  const neighbours = starts.filter((s) => s.key !== scheme.id && s.summary).map((s) => ({ title: s.title, summary: s.summary! }));
  const listed = { ...scheme, neighbours };
  if (kind !== "pdf") {
    // Pasted text or a photo is one "page" only inside ClaimBack: show it as it is, without page numbers.
    return { mode: "single", source: { kind, transcribed: input.transcribed, text: pages.map((p) => p.text).join("\n\n"), name: input.name }, scheme: listed, ...r, quoteChecks: r.quoteChecks.map((c) => ({ ...c, page: null })) };
  }
  return { mode: "single", source: { kind, transcribed: input.transcribed, text, name: input.name, pages }, scheme: listed, ...r };
}

async function readAndCheck(content: string, text: string, pages?: SourcePage[], scope?: SchemeScope): Promise<Omit<CircularAnalysis, "mode" | "source" | "scheme">> {
  const [a, b] = await Promise.allSettled([
    // Thinking off and plain JSON mode: measured 2-6 s per reading instead of 20-90 s, with the same answers
    // on the sample circulars. Zod still checks every answer, and code checks every quote.
    structured({ step: "read circular", model: MODELS.reader, system: READ_SYSTEM, content, schema: SchemeReadingModelSchema, effort: "off", format: "json" }),
    structured({ step: "second reading", model: MODELS.second, system: READ_SYSTEM, content, schema: SchemeReadingModelSchema, effort: "off", format: "json" }),
  ]);
  if (a.status === "rejected") throw a.reason;
  // Anything either reading cannot cite is removed before it is compared, shown or used.
  const first = enforceCitations(toReading(a.value.data), text, pages, scope);
  const second = b.status === "fulfilled" ? enforceCitations(toReading(b.value.data), text, pages, scope).reading : null;
  const primary = first.reading;
  return {
    primary,
    second,
    secondError: b.status === "rejected" ? (b.reason instanceof Error ? b.reason.message : "Second reading failed") : null,
    quoteChecks: checkQuotes(primary, text, pages),
    rejected: first.rejected,
    disagreements: second ? compareReadings(primary, second) : [],
    examples: primary.isScheme ? checkExamples(primary) : [],
    usage: [a.value.usage, ...(b.status === "fulfilled" ? [b.value.usage] : [])],
  };
}
