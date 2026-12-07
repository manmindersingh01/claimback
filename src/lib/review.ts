import type { CircularAnalysis } from "./server/circular";
import type { ProductDecision, SchemeReading, Slab } from "./types";
import { decideProducts, type RegisterProduct } from "./rule";
import { numberInQuote, numbersIn } from "./cite";

/*
 * Turns a circular analysis into the list of things a person must look at before the rule is used.
 * The rule cannot be approved while any of these is open. This is how ClaimBack avoids confident
 * wrong answers: anything not backed by the circular, or read differently by two models, stops here.
 */

export type IssueKind = "rejected" | "quote" | "disagreement" | "question" | "example" | "second_reader" | "unsupported" | "products";

export interface Issue {
  id: string;
  kind: IssueKind;
  title: string;
  detail: string;
  field?: string;
  options?: { primary: string; second: string };
}

const MONEY_FIELDS = new Set(["validFrom", "validTo", "channels", "products", "basis", "measure", "capPerRetailer"]);

export function issuesFor(a: CircularAnalysis): Issue[] {
  if (!a.primary.isScheme) return [];
  const out: Issue[] = [];
  // Values that could not be cited were already removed; the person sees each one and why.
  (a.rejected ?? []).forEach((r, i) =>
    out.push({
      id: `rejected:${i}:${r.field}`,
      kind: "rejected",
      field: r.field,
      title: `Rejected: ${r.label.toLowerCase()} "${r.value}", because ${r.reason}`,
      detail: `${r.quote.trim() ? `The reading quoted "${r.quote}". ` : ""}It is not used. If the circular does state it for this scheme, enter it yourself in the rule.`,
    }),
  );
  for (const q of a.quoteChecks) {
    const drivesMoney = MONEY_FIELDS.has(q.field) || q.field.startsWith("slab:") || q.field.startsWith("case:");
    if (!drivesMoney || q.status === "ok") continue;
    out.push({
      id: `quote:${q.field}`,
      kind: "quote",
      field: q.field,
      title: q.status === "no_quote" ? `${q.label}: no sentence in the circular backs this` : `${q.label}: the quoted words are not in the circular`,
      detail:
        q.status === "no_quote"
          ? `The reading says "${q.value}" without pointing to any sentence. Check it against the circular and correct it below if needed.`
          : `The reading says "${q.value}" and quotes "${q.quote}", but those words do not appear in the circular.`,
    });
  }
  a.primary.slabs.forEach((s, i) => {
    const said = slabQuoteConflict(s);
    if (!said) return;
    out.push({
      id: `slabpay:${i}`,
      kind: "quote",
      field: `slab:${i}`,
      title: `Slab ${i + 1}: the circular says "${said}", but the rule pays ${pays(s)}`,
      detail: `The quote is "${s.quote}". Both readings can make the same mistake, so check how this slab is paid and correct it below.`,
    });
  });
  a.primary.slabs.forEach((s, i) => {
    const other = otherAmountsInRow(s);
    if (other.length === 0) return;
    out.push({
      id: `slabrow:${i}`,
      kind: "quote",
      field: `slab:${i}`,
      title: `Slab ${i + 1}: its row also lists ${other.join(", ")}`,
      detail: `The row is "${s.quote}". A row with several amounts usually pays different products differently, and the rule card pays one amount to every product. Check which products this slab is for, and split them if needed.`,
    });
  });
  const ranges = new Map<string, Slab[]>();
  for (const s of a.primary.slabs) {
    const k = `${s.min}|${s.max ?? "+"}`;
    ranges.set(k, [...(ranges.get(k) ?? []), s]);
  }
  for (const [k, list] of ranges)
    if (list.length > 1 && new Set(list.map(pays)).size > 1)
      out.push({
        id: `slabdup:${k}`,
        kind: "quote",
        title: `Two slabs cover the same range but pay ${list.map(pays).join(" and ")}`,
        detail: "The scheme most likely pays different products different amounts in this range. One rule card cannot do that; split it into one rule per product group, or keep only the slab that applies.",
      });
  // A row that names one amount usually means the slab starts there ("Rs.2,00,000 | 2.50%"). Using that amount as
  // where the slab ends shifts every slab by one row, unless the row itself says "up to" or "below".
  a.primary.slabs.forEach((s, i) => {
    if (s.max === null || !numberInQuote(s.max, s.quote, true)) return;
    if (s.min > 0 && numberInQuote(s.min, s.quote, true)) return;
    if (/\b(up\s*to|upto|below|less than|under|till|until|max(imum)?)\b|<|≤|~|-\s*\d|\bto\b/i.test(s.quote)) return;
    out.push({
      id: `slabend:${i}`,
      kind: "quote",
      field: `slab:${i}`,
      title: `Slab ${i + 1}: its row gives one amount, which the rule uses as where the slab ends`,
      detail: `The row is "${s.quote}". A row with a single amount usually means the slab starts at that amount. Check the circular and correct the slab below if so.`,
    });
  });
  // Two separate passes should agree. When a slab pays an amount the scheme list gives to a scheme sharing these
  // pages, and not to this one (neither the amount nor a range around it), the slab was most likely taken from there.
  const summary = a.scheme?.summary?.trim() ?? "";
  const own = numbersIn(summary);
  a.primary.slabs.forEach((s, i) => {
    if (!summary || numberInQuote(s.benefitValue, summary)) return;
    if (own.length >= 2 && s.benefitValue >= Math.min(...own) && s.benefitValue <= Math.max(...own)) return;
    const other = a.scheme?.neighbours?.find((n) => numberInQuote(s.benefitValue, n.summary));
    if (!other) return;
    out.push({
      id: `slablist:${i}`,
      kind: "quote",
      field: `slab:${i}`,
      title: `Slab ${i + 1} pays ${pays(s)}, which the scheme list gives to "${other.title}", not to this scheme`,
      detail: `The scheme list read this scheme as "${summary}" and "${other.title}" as "${other.summary}". The slab may have been taken from that scheme. Check it against the circular.`,
    });
  });
  // Slabs that leave a stretch paying nothing, such as "up to 4.99 lakh" followed by "5 lakh".
  const step = 1; // one rupee, or one unit or case
  const chain = [...a.primary.slabs].sort((x, y) => x.min - y.min);
  chain.forEach((s, i) => {
    const next = chain[i + 1];
    if (!next || s.max === null || next.min === s.min || next.min <= s.max + step) return;
    const unit = a.primary.measure.value === "value" ? (n: number) => `Rs ${n.toLocaleString("en-IN")}` : (n: number) => `${n} ${a.primary.measure.value}`;
    out.push({
      id: `slabgap:${i}`,
      kind: "quote",
      field: `slab:${a.primary.slabs.indexOf(next)}`,
      title: `Nothing is paid between ${unit(s.max)} and ${unit(next.min)}`,
      detail: `One slab ends at ${unit(s.max)} and the next starts at ${unit(next.min)}. Check whether the circular means the first slab to run up to the next one, and correct the slab below if so.`,
    });
  });
  for (const d of a.disagreements)
    out.push({
      id: `diff:${d.field}`,
      kind: "disagreement",
      field: d.field,
      title: `${d.label}: the two readings differ`,
      detail: "Two different models read the circular separately. Pick the reading that matches it.",
      options: { primary: d.primary, second: d.second },
    });
  a.primary.questions.forEach((q, i) =>
    out.push({ id: `question:${i}`, kind: "question", title: "The circular leaves this unclear", detail: q }),
  );
  a.examples.forEach((e, i) => {
    if (e.ok === false)
      out.push({
        id: `example:${i}`,
        kind: "example",
        title: "The circular's own example does not come out the same",
        detail: `The circular's example gives ${e.expected}; this reading gives ${e.computed}. Example: "${e.quote}"`,
      });
  });
  if (a.secondError)
    out.push({
      id: "second",
      kind: "second_reader",
      title: "The second reading failed",
      detail: `Only one model read this circular, so nothing was cross-checked. (${a.secondError})`,
    });
  a.primary.unsupported.forEach((u, i) =>
    out.push({
      id: `unsupported:${i}`,
      kind: "unsupported",
      title: "Part of this scheme cannot be calculated",
      detail: `${u.text}${u.quote ? ` ("${u.quote}")` : ""}. ClaimBack leaves it out of the claim.`,
    }),
  );
  return out;
}

const PER_UNIT = /(\bper\s*|\/\s*)(unit|units|pc|pcs|piece|pieces)\b/i;
const PER_CASE = /(\bper\s*|\/\s*)(case|cases|carton|cartons)\b/i;

/** "per unit" or "per case" when the slab's own quote says so but the reading pays the slab another way. */
/**
 * Other money amounts written in a slab's own row that the slab does not use. "Slab A | 70 | Rs 450 | Rs 250 | Rs 200"
 * read as Rs 450 per unit leaves Rs 250 and Rs 200 unexplained: the row pays different products differently.
 * Percent slabs look at other percentages; rupee slabs at rupee amounts and bare number cells of a table row.
 */
export function otherAmountsInRow(s: Slab): string[] {
  const used = [s.benefitValue, s.min, s.max ?? -1, (s.max ?? -2) + 1, s.perEvery ?? -1];
  const near = (n: number) => used.some((u) => Math.abs(u - n) <= Math.max(0.011, Math.abs(u) * 0.0005));
  const found: number[] = [];
  if (s.benefitType === "percent") {
    for (const m of s.quote.matchAll(/(\d+(?:\.\d+)?)\s*%/g)) found.push(parseFloat(m[1]));
  } else {
    for (const m of s.quote.matchAll(/(?:₹|\brs\.?|\binr)\s*(\d[\d,]*(?:\.\d+)?)/gi)) found.push(parseFloat(m[1].replace(/,/g, "")));
    for (const cell of s.quote.split("|")) {
      const m = cell.trim().match(/^(\d[\d,]*(?:\.\d+)?)\s*(?:\/-)?$/);
      if (m) found.push(parseFloat(m[1].replace(/,/g, "")));
    }
  }
  const extra = [...new Set(found.filter((n) => n > 0 && !near(n)))];
  return extra.map((n) => (s.benefitType === "percent" ? `${n}%` : `Rs ${n.toLocaleString("en-IN")}`));
}

export function slabQuoteConflict(s: Slab): string | null {
  if (PER_UNIT.test(s.quote) && s.benefitType !== "per_unit" && s.benefitType !== "free_units") return "per unit";
  if (PER_CASE.test(s.quote) && (s.benefitType === "percent" || s.benefitType === "flat" || s.benefitType === "per_unit")) return "per case";
  return null;
}

function pays(s: Slab): string {
  if (s.benefitType === "percent") return `${s.benefitValue}%`;
  if (s.benefitType === "per_unit") return `Rs ${s.benefitValue} per unit`;
  if (s.benefitType === "per_case") return `Rs ${s.benefitValue} per case`;
  if (s.benefitType === "free_units") return `${s.benefitValue} free per ${s.perEvery ?? "?"}`;
  return `flat Rs ${s.benefitValue}`;
}

/** Products the two readings would treat differently, once the register's products are known. */
export function productDisagreement(
  primary: SchemeReading,
  second: SchemeReading | null,
  products: RegisterProduct[],
): { issue: Issue | null; keys: Set<string> } {
  if (!second || !second.isScheme) return { issue: null, keys: new Set() };
  const a = decideProducts(primary.products, primary.caseSizes, products);
  const b = new Map(decideProducts(second.products, second.caseSizes, products).map((d) => [d.key, d]));
  const differ = a.filter((d) => b.get(d.key)?.included !== d.included);
  if (differ.length === 0) return { issue: null, keys: new Set() };
  return {
    keys: new Set(differ.map((d) => d.key)),
    issue: {
      id: `products:${differ.map((d) => d.key).join(",")}`,
      kind: "products",
      title: "The two readings pick different products",
      detail: `They disagree on: ${differ.map((d) => d.name).join(", ")}. Check the product list against the circular.`,
    },
  };
}

export function missingCaseSizes(measure: string, slabs: { benefitType: string }[], decisions: ProductDecision[]): string[] {
  const needs = measure === "cases" || slabs.some((s) => s.benefitType === "per_case");
  if (!needs) return [];
  return decisions.filter((d) => d.included && !d.caseSize).map((d) => d.name);
}
