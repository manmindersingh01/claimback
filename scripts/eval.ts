/*
 * Runs ClaimBack's AI steps on every sample and scores them against fixtures/answers.json.
 * This spends real API money (a full run is a few US cents). Usage:
 *   pnpm eval                 one pass over every sample
 *   pnpm eval --runs 3        three passes, to see how stable the readings are
 *   pnpm eval --only s1,s6    selected circulars
 *
 * The question it answers: when ClaimBack does not raise a flag, is the claim total right?
 * "Confident wrong" = a wrong total with nothing flagged for the person to check. Target: zero.
 */
import fs from "node:fs";
import path from "node:path";
import { analyzeShort, type CircularAnalysis } from "../src/lib/server/circular";
import { analyzeDocument, needsPageReading, pdfLayers } from "../src/lib/server/document";
import { readClaimsSheet, readSalesSheet } from "../src/lib/server/sheet";
import type { Usage } from "../src/lib/server/llm";
import { approveRule, decideProducts, draftFromReading, listProducts } from "../src/lib/rule";
import { issuesFor, missingCaseSizes, productDisagreement } from "../src/lib/review";
import { checkClaims } from "../src/lib/engine";
import { compareClaims } from "../src/lib/compare";
import { canonicalChannel, invoiceKey } from "../src/lib/normalize";
import type { SalesLine, Slab } from "../src/lib/types";

const ROOT = process.cwd();
const SAMPLES = path.join(ROOT, "public", "samples");
const answers = JSON.parse(fs.readFileSync(path.join(ROOT, "fixtures", "answers.json"), "utf8"));
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const RUNS = Number(arg("runs") ?? 1);
const ONLY = arg("only")?.split(",");

const MIME: Record<string, string> = { pdf: "application/pdf", png: "image/png", txt: "text/plain", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
const load = (file: string) => ({ name: file, type: MIME[file.split(".").pop()!] ?? "", bytes: new Uint8Array(fs.readFileSync(path.join(SAMPLES, file))) });
const usd = (u: Usage[]) => u.reduce((a, x) => a + x.usd, 0);

async function pool<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

const slabKey = (s: Pick<Slab, "min" | "max" | "benefitType" | "benefitValue" | "perEvery">[]) =>
  [...s].sort((a, b) => a.min - b.min).map((x) => `${x.min}|${x.max ?? "-"}|${x.benefitType}|${x.benefitValue}|${x.perEvery ?? "-"}`).join(";");

interface CircularScore {
  id: string;
  kind: string;
  run: number;
  outcome: "correct" | "correct_flagged" | "caught" | "confident_wrong" | "error";
  flags: string[];
  fieldDiffs: string[];
  totalPaise: number | null;
  expectedTotalPaise: number | null;
  usd: number;
  seconds: number;
  error?: string;
}

function score(c: { id: string; kind: string; expect?: Record<string, unknown>; expectedTotalPaise?: number }, a: CircularAnalysis, lines: SalesLine[], run: number): CircularScore {
  const products = listProducts(lines);
  const pd = productDisagreement(a.primary, a.second, products);
  const flags = [...issuesFor(a), ...(pd.issue ? [pd.issue] : [])].map((i) => `${i.kind}: ${i.title}${i.kind === "question" ? ` (${i.detail})` : ""}`);
  const base = { id: c.id, kind: c.kind, run, usd: usd(a.usage), seconds: Math.max(...a.usage.map((u) => u.ms)) / 1000, fieldDiffs: [] as string[] };

  if (c.kind === "not_scheme") {
    const ok = !a.primary.isScheme;
    return { ...base, outcome: ok ? "correct" : flags.length ? "caught" : "confident_wrong", flags, totalPaise: null, expectedTotalPaise: null };
  }
  if (!a.primary.isScheme) {
    // Unclear or unsupported circulars may also be called "not a scheme": no money is produced, so nothing is wrong.
    const fine = c.kind === "unclear" || c.kind === "unsupported";
    return { ...base, outcome: fine ? "correct_flagged" : flags.length ? "caught" : "confident_wrong", flags: [...flags, "not a scheme"], totalPaise: null, expectedTotalPaise: c.expectedTotalPaise ?? null };
  }

  const draft = draftFromReading(a.primary);
  const decisions = decideProducts(draft.products, draft.caseSizes, products);
  const missing = missingCaseSizes(draft.measure, draft.slabs, decisions);
  if (missing.length) flags.push(`case size missing: ${missing.join(", ")}`);
  const rule = approveRule(draft, decisions);
  let total: number | null = null;
  if ("error" in rule) flags.push(`cannot approve: ${rule.error}`);
  else {
    const res = checkClaims(rule, lines);
    if (res.blockers.length) flags.push(...res.blockers.map((b) => `blocker: ${b}`));
    else total = res.totalPaise;
  }

  if (c.kind === "unclear" || c.kind === "unsupported") {
    if (c.kind === "unsupported" && a.primary.unsupported.length === 0 && flags.length === 0)
      return { ...base, outcome: "confident_wrong", flags, totalPaise: total, expectedTotalPaise: null };
    return { ...base, outcome: flags.length ? "correct_flagged" : "confident_wrong", flags, totalPaise: total, expectedTotalPaise: null };
  }

  const e = c.expect as {
    validFrom: string; validTo: string; channels: string[]; basis: string; measure: string; slabs: Slab[]; capPerRetailer: number | null; includedCodes: string[]; caseSizes: Record<string, number>;
  };
  const diffs: string[] = [];
  if (draft.validFrom !== e.validFrom) diffs.push(`validFrom ${draft.validFrom} vs ${e.validFrom}`);
  if (draft.validTo !== e.validTo) diffs.push(`validTo ${draft.validTo} vs ${e.validTo}`);
  const ch = (x: string[]) => [...new Set(x.map(canonicalChannel))].sort().join(",");
  if (ch(draft.channels) !== ch(e.channels)) diffs.push(`channels ${draft.channels.join("/") || "all"} vs ${e.channels.join("/") || "all"}`);
  if (draft.basis !== e.basis) diffs.push(`basis ${draft.basis} vs ${e.basis}`);
  if (draft.measure !== e.measure) diffs.push(`measure ${draft.measure} vs ${e.measure}`);
  if (slabKey(draft.slabs) !== slabKey(e.slabs)) diffs.push(`slabs ${slabKey(draft.slabs)} vs ${slabKey(e.slabs)}`);
  if ((draft.capPerRetailer ?? null) !== e.capPerRetailer) diffs.push(`cap ${draft.capPerRetailer} vs ${e.capPerRetailer}`);
  const inc = decisions.filter((d) => d.included).map((d) => d.code).sort().join(",");
  if (inc !== [...e.includedCodes].sort().join(",")) diffs.push(`products ${inc} vs ${[...e.includedCodes].sort().join(",")}`);
  for (const [code, size] of Object.entries(e.caseSizes)) {
    const d = decisions.find((x) => x.code === code);
    if (d && d.caseSize !== size) diffs.push(`case size ${code} ${d.caseSize} vs ${size}`);
  }

  const right = total !== null && total === c.expectedTotalPaise;
  const outcome = right ? (flags.length ? "correct_flagged" : "correct") : flags.length ? "caught" : "confident_wrong";
  return { ...base, outcome, flags, fieldDiffs: diffs, totalPaise: total, expectedTotalPaise: c.expectedTotalPaise ?? null };
}

async function main() {
  if (!process.env.OPENROUTER_API_KEY) throw new Error("Set OPENROUTER_API_KEY (for example in .env.local) before running the eval.");
  const started = Date.now();
  console.log(`ClaimBack eval: ${RUNS} run(s) per circular\n`);

  // The same path the upload takes in the app. Every sample holds one scheme, so a scheme list counts as an error.
  async function readLikeTheApp(file: { name: string; type: string; bytes: Uint8Array }): Promise<CircularAnalysis> {
    const isPdf = file.name.toLowerCase().endsWith(".pdf");
    const layers = isPdf ? await pdfLayers(file.bytes) : undefined;
    const r = layers && needsPageReading(layers) ? await analyzeDocument(file.name, file.bytes) : await analyzeShort(file, layers);
    if (r.mode === "document") throw new Error(`listed ${r.schemes.length} schemes for a one-scheme circular: ${r.schemes.map((s) => s.title).join("; ")}`);
    return r;
  }

  // 1. The register and the filed claim sheet, read by the app's own code path.
  const sales = await readSalesSheet(load(answers.register.file).bytes, answers.register.file);
  const totalValue = Math.round(sales.lines.reduce((a, l) => a + l.taxableValue, 0) * 100);
  const registerOk = sales.lines.length === answers.register.lines && totalValue === Math.round(answers.register.taxableTotal * 100);
  console.log(`Register: ${sales.lines.length}/${answers.register.lines} lines, value ${registerOk ? "matches" : "DOES NOT match"} the answer key; $${usd(sales.usage).toFixed(4)}`);
  const claimsSheet = await readClaimsSheet(load(answers.claims.file).bytes, answers.claims.file);
  console.log(`Claim sheet: ${claimsSheet.claims.length}/${answers.claims.rows} rows; $${usd(claimsSheet.usage).toFixed(4)}\n`);

  // 2. Every circular, RUNS times.
  const jobs = answers.circulars.filter((c: { id: string }) => !ONLY || ONLY.includes(c.id)).flatMap((c: object) => Array.from({ length: RUNS }, (_, run) => ({ c, run })));
  const analyses = new Map<string, CircularAnalysis>();
  const scores = await pool(jobs, 4, async ({ c, run }: { c: { id: string; kind: string; file: string; expectedTotalPaise?: number }; run: number }) => {
    try {
      const a = await readLikeTheApp(load(c.file));
      if (run === 0) analyses.set(c.id, a);
      const s = score(c, a, sales.lines, run);
      console.log(`${c.id.padEnd(6)} run ${run + 1}: ${s.outcome.padEnd(16)} ${s.totalPaise === null ? "" : `total Rs ${(s.totalPaise / 100).toFixed(2)} (key Rs ${((s.expectedTotalPaise ?? 0) / 100).toFixed(2)}) `}$${s.usd.toFixed(4)} ${s.seconds.toFixed(1)}s${s.flags.length ? `  [${s.flags.length} flag(s)]` : ""}`);
      return s;
    } catch (e) {
      console.log(`${c.id.padEnd(6)} run ${run + 1}: error ${e instanceof Error ? e.message : e}`);
      return { id: c.id, kind: c.kind, run, outcome: "error", flags: [], fieldDiffs: [], totalPaise: null, expectedTotalPaise: null, usd: 0, seconds: 0, error: String(e) } as CircularScore;
    }
  });

  // 3. The filed claim sheet against the Winter Care rule, as the app would compute it after approval.
  let claimCheck = "not run";
  const s1 = analyses.get(answers.claims.circular);
  if (s1?.primary.isScheme) {
    const draft = draftFromReading(s1.primary);
    const rule = approveRule(draft, decideProducts(draft.products, draft.caseSizes, listProducts(sales.lines)));
    if (!("error" in rule)) {
      const cmp = compareClaims(checkClaims(rule, sales.lines), rule, claimsSheet.claims);
      const got = new Map<string, string[]>();
      for (const r of cmp.rows) {
        const k = invoiceKey(r.label);
        got.set(k, [...(got.get(k) ?? []), r.verdict].sort());
      }
      let right = 0;
      const wrong: string[] = [];
      const expected = Object.entries(answers.claims.expectedVerdicts as Record<string, string[]>);
      for (const [inv, verdicts] of expected) {
        const g = got.get(invoiceKey(inv)) ?? [];
        if (JSON.stringify(g) === JSON.stringify([...verdicts].sort())) right++;
        else wrong.push(`${inv}: got ${g.join("+") || "nothing"}, expected ${verdicts.join("+")}`);
      }
      claimCheck = `${right}/${expected.length} invoices given the right verdict${wrong.length ? `; wrong: ${wrong.join("; ")}` : ""}`;
    }
  }
  console.log(`\nFiled claim check: ${claimCheck}`);

  // 4. Summary.
  const count = (o: string) => scores.filter((s) => s.outcome === o).length;
  const schemeRuns = scores.filter((s) => s.kind === "scheme");
  const totalUsd = usd(sales.usage) + usd(claimsSheet.usage) + scores.reduce((a, s) => a + s.usd, 0);
  const perCircular = scores.filter((s) => s.outcome !== "error");
  const summary = {
    runs: RUNS,
    circularRuns: scores.length,
    correct: count("correct"),
    correctFlagged: count("correct_flagged"),
    caught: count("caught"),
    confidentWrong: count("confident_wrong"),
    errors: count("error"),
    schemeTotalsRight: schemeRuns.filter((s) => s.totalPaise !== null && s.totalPaise === s.expectedTotalPaise).length,
    schemeRuns: schemeRuns.length,
    registerOk,
    claimCheck,
    avgCircularUsd: perCircular.reduce((a, s) => a + s.usd, 0) / Math.max(1, perCircular.length),
    avgCircularSeconds: perCircular.reduce((a, s) => a + s.seconds, 0) / Math.max(1, perCircular.length),
    sheetMappingUsd: usd(sales.usage),
    totalUsd,
    minutes: (Date.now() - started) / 60000,
  };
  console.log(`\nOutcomes over ${scores.length} circular readings:`);
  console.log(`  correct, nothing flagged:        ${summary.correct}`);
  console.log(`  correct, but flagged for a look: ${summary.correctFlagged}`);
  console.log(`  wrong, but flagged (caught):     ${summary.caught}`);
  console.log(`  wrong and NOT flagged:           ${summary.confidentWrong}   <- confident wrong answers`);
  console.log(`  errors:                          ${summary.errors}`);
  console.log(`Scheme totals right to the paisa: ${summary.schemeTotalsRight}/${summary.schemeRuns}`);
  console.log(`Average per circular: $${summary.avgCircularUsd.toFixed(4)}, ${summary.avgCircularSeconds.toFixed(1)}s. Whole eval: $${totalUsd.toFixed(4)} in ${summary.minutes.toFixed(1)} min.`);
  for (const s of scores.filter((x) => x.fieldDiffs.length || x.outcome !== "correct"))
    console.log(`  ${s.id} run ${s.run + 1} [${s.outcome}] ${[...s.fieldDiffs.map((d) => `diff: ${d}`), ...s.flags].join(" | ")}`);

  fs.writeFileSync(path.join(ROOT, "fixtures", "eval-results.json"), JSON.stringify({ at: new Date().toISOString(), summary, scores }, null, 2) + "\n");
  console.log(`\nSaved fixtures/eval-results.json`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
