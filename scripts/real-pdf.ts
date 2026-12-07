/*
 * Runs ClaimBack's long-document path on any real PDF circular and writes a report.
 *   pnpm real-pdf path/to/circular.pdf [out.json]
 * Steps: read every page (text layer + vision transcription), split into schemes with page ranges,
 * then read every scheme that can be worked out from a sales register, with a page for every quote.
 * Spends real API money (about Rs 3 for a 50-page deck). The PDF and the report are not committed.
 */
import fs from "node:fs";
import path from "node:path";
import { analyzeDocument } from "../src/lib/server/document";
import { analyzeScheme } from "../src/lib/server/circular";
import { pool } from "../src/lib/server/pool";
import { describeSlab } from "../src/lib/engine";
import type { Usage } from "../src/lib/server/llm";

const file = process.argv[2];
const out = process.argv[3] ?? path.join(path.dirname(file), "claimback-report.json");
if (!file) throw new Error("Usage: pnpm real-pdf path/to/circular.pdf [out.json]");
const usd = (u: Usage[]) => u.reduce((a, x) => a + x.usd, 0);

void (async () => {
  const t0 = Date.now();
  let last = "";
  const doc = await analyzeDocument(path.basename(file), new Uint8Array(fs.readFileSync(file)), (p) => {
    const line = `${p.stage === "pages" ? "Reading pages" : "Finding schemes"}: ${p.done}/${p.total}`;
    if (line !== last) process.stdout.write(`\r${(last = line)}        `);
  });
  const tDoc = (Date.now() - t0) / 1000;
  console.log(`\n${doc.pageCount} pages read, ${doc.pages.filter((p) => p.transcribed).length} transcribed from images, in ${tDoc.toFixed(0)} s for $${usd(doc.usage).toFixed(4)}`);
  console.log(`${doc.schemes.length} schemes found (${doc.schemes.filter((s) => s.calculable).length} can be worked out from a sales register); ${doc.rejected.length} rejected because their heading was not on the cited page`);
  for (const r of doc.rejected) console.log(`  rejected: ${r.title} (${r.pages}): ${r.reason}`);

  const t1 = Date.now();
  const calculable = doc.schemes.filter((s) => s.calculable);
  const reads = await pool(calculable, 6, async (s) => {
    try {
      // The same request the app sends: every listed scheme whose pages overlap this one, so shared pages divide by scheme.
      const starts = doc.schemes
        .filter((x) => x.firstPage <= s.lastPage && x.lastPage >= s.firstPage)
        .map((x) => ({ key: x.id, title: x.title, page: x.headingPage, lastPage: x.lastPage, quote: x.headingQuote, ownBlock: x.ownBlock, summary: x.summary }));
      const a = await analyzeScheme({
        name: doc.name,
        kind: doc.kind,
        pages: doc.pages,
        scheme: { id: s.id, title: s.title, firstPage: s.firstPage, lastPage: s.lastPage, summary: s.summary },
        starts,
        transcribed: doc.pages.some((p) => p.transcribed),
      });
      return { id: s.id, ok: true as const, a };
    } catch (e) {
      return { id: s.id, ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  });
  const tRead = (Date.now() - t1) / 1000;

  console.log(`\n${"ID".padEnd(4)} ${"Pages".padEnd(8)} ${"Kind".padEnd(14)} Title`);
  for (const s of doc.schemes) {
    console.log(`${s.id.padEnd(4)} ${(s.firstPage === s.lastPage ? `${s.firstPage}` : `${s.firstPage}-${s.lastPage}`).padEnd(8)} ${s.kind.padEnd(14)} ${s.title}${s.calculable ? "" : "  [not calculable]"}`);
    const r = reads.find((x) => x.id === s.id);
    if (!r) continue;
    if (!r.ok) {
      console.log(`       ERROR ${r.error}`);
      continue;
    }
    const p = r.a.primary;
    const cite = (field: string) => {
      const c = r.a.quoteChecks.find((q) => q.field === field);
      return c ? (c.status === "ok" ? `p.${c.page ?? "?"}` : c.status) : "-";
    };
    console.log(`       period ${p.validFrom.value ?? "?"} to ${p.validTo.value ?? "?"} [${cite("validFrom")}]; outlets ${p.channels.value.join("/") || "all"} [${cite("channels")}]; per ${p.basis.value}/${p.measure.value}`);
    p.slabs.forEach((sl, i) => console.log(`       slab ${describeSlab(sl, p.measure.value)} [${cite(`slab:${i}`)}]`));
    console.log(`       products: ${[...p.products.includeNames, ...p.products.includeCodes].join(", ") || (p.products.allProducts ? "all" : "none")} [${cite("products")}]`);
    if (r.a.rejected.length) console.log(`       REJECTED (no citation): ${r.a.rejected.map((x) => `${x.label} "${x.value}"`).join("; ")}`);
    if (r.a.disagreements.length) console.log(`       readings differ on: ${r.a.disagreements.map((d) => d.label).join(", ")}`);
    if (p.questions.length) console.log(`       questions: ${p.questions.length}`);
  }
  const readUsage = reads.flatMap((r) => (r.ok ? r.a.usage : []));
  const checks = reads.flatMap((r) => (r.ok ? r.a.quoteChecks : []));
  const cited = checks.filter((c) => c.status === "ok").length;
  console.log(`\nRead ${reads.filter((r) => r.ok).length}/${calculable.length} calculable schemes in ${tRead.toFixed(0)} s for $${usd(readUsage).toFixed(4)}.`);
  console.log(`Kept fields with a page citation: ${cited}/${checks.length}. Rejected for no citation: ${reads.reduce((a, r) => a + (r.ok ? r.a.rejected.length : 0), 0)}.`);
  console.log(`Total: ${((Date.now() - t0) / 1000).toFixed(0)} s, $${(usd(doc.usage) + usd(readUsage)).toFixed(4)}.`);
  fs.writeFileSync(out, JSON.stringify({ doc: { ...doc, pages: doc.pages.map((p) => ({ n: p.n, transcribed: p.transcribed, text: p.text })) }, reads }, null, 2));
  console.log(`Report: ${out}`);
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
