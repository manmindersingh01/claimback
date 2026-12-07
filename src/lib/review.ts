import type { CircularAnalysis } from "./server/circular";
import type { ProductDecision, SchemeReading, Slab } from "./types";
import { decideProducts, type RegisterProduct } from "./rule";

/*
 * Turns a circular analysis into the list of things a person must look at before the rule is used.
 * The rule cannot be approved while any of these is open. This is how ClaimBack avoids confident
 * wrong answers: anything not backed by the circular, or read differently by two models, stops here.
 */

export type IssueKind = "quote" | "disagreement" | "question" | "example" | "second_reader" | "unsupported" | "products";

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
