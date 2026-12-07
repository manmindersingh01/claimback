import type { ApprovedRule, Basis, Measure, ProductDecision, SalesLine, SchemeReading, Slab } from "./types";
import { canonicalChannel, nameMatches, nameTokens, productKey, quoteFound } from "./normalize";
import { pickSlab } from "./engine";
import { citePage, foreignPart, numberInQuote, quoteInSource, type SchemeScope, type SourcePage } from "./cite";

/*
 * Everything between "the model read the circular" and "a person approved the rule":
 * checking the quotes, comparing two independent readings, testing the circular's own
 * worked examples, and matching the circular's products to the products in the register.
 */

/* ---------- 1. Quote checks ---------- */

export type QuoteStatus = "ok" | "no_quote" | "quote_not_found";

export interface FieldCheck {
  field: string;
  label: string;
  value: string;
  quote: string;
  status: QuoteStatus;
  page: number | null; // page of the PDF the quote is on, when the source has pages
}

function status(q: string, source: string, pages?: SourcePage[]): QuoteStatus {
  if (!q.trim()) return "no_quote";
  return quoteInSource(q, source, pages) ? "ok" : "quote_not_found";
}

export function checkQuotes(r: SchemeReading, source: string, pages?: SourcePage[]): FieldCheck[] {
  if (!r.isScheme) return [];
  const out: FieldCheck[] = [];
  const add = (field: string, label: string, value: string, q: string) =>
    out.push({ field, label, value, quote: q, status: status(q, source, pages), page: pages ? citePage(q, pages) : null });

  if (r.schemeCode.value) add("schemeCode", "Scheme code", r.schemeCode.value, r.schemeCode.quote);
  add("validFrom", "Starts", r.validFrom.value ?? "not stated", r.validFrom.quote);
  add("validTo", "Ends", r.validTo.value ?? "not stated", r.validTo.quote);
  if (r.channels.value.length > 0) add("channels", "Outlets", r.channels.value.join(", "), r.channels.quote);
  const named = productNamesCited(r.products, source, pages);
  if (status(r.products.quote, source, pages) !== "ok" && named)
    // No single sentence lists the products, but every product named is written in the circular: cite the first.
    out.push({ field: "products", label: "Products", value: describeScope(r.products), quote: named.quote, status: "ok", page: named.page });
  else add("products", "Products", describeScope(r.products), r.products.quote);
  add("basis", "Counted per", BASIS_LABEL[r.basis.value], r.basis.quote);
  add("measure", "Slabs measured in", r.measure.value, r.measure.quote);
  r.slabs.forEach((s, i) => add(`slab:${i}`, `Slab ${i + 1}`, slabText(s), s.quote));
  r.caseSizes.forEach((c, i) => add(`case:${i}`, `Case size`, `${c.product}: ${c.units} units`, c.quote));
  if (r.capPerRetailer.value !== null)
    add("capPerRetailer", "Cap per retailer", `Rs ${r.capPerRetailer.value}`, r.capPerRetailer.quote);
  if (r.claimDeadline.value) add("claimDeadline", "Claim by", r.claimDeadline.value, r.claimDeadline.quote);
  return out;
}

/** Every product name and code in the scope is written in the circular (or null if any is not, or none is named). */
export function productNamesCited(p: SchemeReading["products"], source: string, pages?: SourcePage[]): { quote: string; page: number | null } | null {
  const names = [...p.includeCodes, ...p.includeNames, ...p.excludeCodes, ...p.excludeNames].filter((n) => n.trim());
  if (names.length === 0 || p.allProducts) return null;
  // Word by word: "Shampoo 5ml sachet strips" is cited by "the 5 ml sachet strips" on a Shampoo circular.
  const words = new Set(nameTokens([source, ...(pages ?? []).flatMap((pg) => [pg.text, pg.layerText ?? ""])].join(" ")));
  if (!names.every((n) => nameTokens(n).length > 0 && nameTokens(n).every((t) => words.has(t)))) return null;
  const first = [...p.includeCodes, ...p.includeNames][0] ?? names[0];
  const page = pages?.find((pg) => nameTokens(first).every((t) => nameTokens(`${pg.text} ${pg.layerText ?? ""}`).includes(t)))?.n ?? null;
  return { quote: first, page };
}

export const BASIS_LABEL: Record<Basis, string> = {
  invoice_line: "each invoice line",
  invoice: "each invoice (bill)",
  retailer_period: "each retailer over the scheme period",
};

export function describeScope(p: SchemeReading["products"]): string {
  const inc = p.allProducts ? "all products" : [...p.includeCodes, ...p.includeNames].join(", ") || "none stated";
  const exc = [...p.excludeCodes, ...p.excludeNames];
  return exc.length ? `${inc}; except ${exc.join(", ")}` : inc;
}

export function slabText(s: Slab): string {
  const range = s.max === null ? `${s.min}+` : `${s.min} to ${s.max}`;
  const benefit =
    s.benefitType === "percent"
      ? `${s.benefitValue}%`
      : s.benefitType === "per_unit"
        ? `Rs ${s.benefitValue}/unit`
        : s.benefitType === "per_case"
          ? `Rs ${s.benefitValue}/case`
          : s.benefitType === "free_units"
            ? `${s.benefitValue} free per ${s.perEvery ?? "?"}`
            : `flat Rs ${s.benefitValue}`;
  return `${range}: ${benefit}`;
}

/* ---------- 1b. Reject what cannot be cited ---------- */

export interface RejectedField {
  field: string;
  label: string;
  value: string;
  quote: string;
  reason: string;
}

/**
 * Removes every value the circular does not back with a quote that code can find.
 * Removed values are listed so the person sees exactly what was rejected and why; they never drive money.
 * Outlets, "counted per" and "measured in" cannot simply be emptied (an empty outlet list would mean
 * "all outlets"), so those stay in place and are raised for the person to confirm instead.
 */
/**
 * Removes every value that cannot be cited and says why. With a scope (one scheme read out of pages that hold
 * several), a money value must also be quoted from that scheme's own part of the page, not another scheme's.
 */
export function enforceCitations(r: SchemeReading, source: string, pages?: SourcePage[], scope?: SchemeScope): { reading: SchemeReading; rejected: RejectedField[] } {
  if (!r.isScheme) return { reading: r, rejected: [] };
  const ok = (q: string) => !!q.trim() && quoteInSource(q, source, pages);
  const rejected: RejectedField[] = [];
  const reject = (field: string, label: string, value: string, quote: string, why?: string) =>
    rejected.push({
      field,
      label,
      value,
      quote,
      reason: why ?? (quote.trim() ? "the quoted words are not in the circular" : "no sentence in the circular was given for it"),
    });
  // A value is cited only if its quote is in the circular and every number it claims is written in that quote.
  const NUMBERS_MISSING = "its numbers are not in the words it quotes";
  // The reason a quote belongs to another scheme on the same pages, or null when it is this scheme's or shared.
  const elsewhere = (quote: string): string | null => {
    if (!scope || !pages) return null;
    const f = foreignPart(quote, pages, scope);
    if (!f) return null;
    const names = f.owners.map((k) => `"${scope.titles[k] ?? k}"`).join(", ");
    return `those words are in the part of page ${f.page} that belongs to another scheme, ${names}`;
  };
  const out: SchemeReading = JSON.parse(JSON.stringify(r));

  const scalars = [
    ["validFrom", "Start date"],
    ["validTo", "End date"],
    ["schemeCode", "Scheme code"],
    ["brand", "Company"],
    ["capPerRetailer", "Cap per retailer"],
    ["claimDeadline", "Claim deadline"],
  ] as const;
  for (const [field, label] of scalars) {
    const f = out[field] as { value: string | number | null; quote: string };
    if (f.value !== null && f.value !== "" && !ok(f.quote)) {
      reject(field, label, String(f.value), f.quote);
      (out[field] as { value: string | number | null; quote: string }) = { value: null, quote: "" };
    }
  }

  out.slabs = out.slabs.filter((s) => {
    if (!ok(s.quote)) {
      reject("slab", "Slab", slabText(s), s.quote);
      return false;
    }
    if (!(s.benefitValue > 0)) {
      reject("slab", "Slab", slabText(s), s.quote, "it pays nothing");
      return false;
    }
    const numbersOk =
      numberInQuote(s.benefitValue, s.quote) &&
      (s.min <= 0 || numberInQuote(s.min, s.quote, true)) &&
      (s.benefitType !== "free_units" || (s.perEvery !== null && numberInQuote(s.perEvery, s.quote)));
    if (!numbersOk) {
      reject("slab", "Slab", slabText(s), s.quote, NUMBERS_MISSING);
      return false;
    }
    const why = elsewhere(s.quote);
    if (why) {
      reject("slab", "Slab", slabText(s), s.quote, why);
      return false;
    }
    return true;
  });
  out.caseSizes = out.caseSizes.filter((c) => {
    if (ok(c.quote) && numberInQuote(c.units, c.quote)) return true;
    reject("case", "Case size", `${c.product}: ${c.units} units`, c.quote, ok(c.quote) ? NUMBERS_MISSING : undefined);
    return false;
  });
  if (out.capPerRetailer.value !== null && ok(out.capPerRetailer.quote)) {
    const why = numberInQuote(out.capPerRetailer.value, out.capPerRetailer.quote) ? elsewhere(out.capPerRetailer.quote) : NUMBERS_MISSING;
    if (why) {
      reject("capPerRetailer", "Cap per retailer", String(out.capPerRetailer.value), out.capPerRetailer.quote, why);
      out.capPerRetailer = { value: null, quote: "" };
    }
  }

  const p = out.products;
  const hasScope = p.allProducts || p.includeCodes.length + p.includeNames.length + p.excludeCodes.length + p.excludeNames.length > 0;
  if (hasScope && !ok(p.quote) && !productNamesCited(p, source, pages)) {
    reject("products", "Products", describeScope(p), p.quote);
    out.products = { allProducts: false, includeCodes: [], includeNames: [], excludeCodes: [], excludeNames: [], quote: "" };
  }

  out.conditions = out.conditions.filter((c) => {
    if (ok(c.quote)) return true;
    reject("condition", "Condition", c.text, c.quote);
    return false;
  });
  out.workedExamples = out.workedExamples.filter((e) => {
    if (ok(e.quote)) return true;
    reject("example", "Worked example", String(e.expectedBenefit), e.quote);
    return false;
  });
  return { reading: out, rejected };
}

/* ---------- 2. Two independent readings ---------- */

export interface Disagreement {
  field: string;
  label: string;
  primary: string;
  second: string;
}

const slabsKey = (slabs: Slab[]) =>
  [...slabs]
    .sort((a, b) => a.min - b.min)
    .map((s) => `${s.min}|${s.max ?? "inf"}|${s.benefitType}|${s.benefitValue}|${s.benefitType === "free_units" ? s.perEvery : ""}`)
    .join(";");

const casesKey = (c: SchemeReading["caseSizes"]) =>
  c
    .map((x) => `${nameTokens(x.product).sort().join(" ")}=${x.units}`)
    .sort()
    .join(";");

const channelsKey = (c: string[]) => [...new Set(c.map(canonicalChannel))].sort().join(",");

export function compareReadings(a: SchemeReading, b: SchemeReading): Disagreement[] {
  const out: Disagreement[] = [];
  const diff = (field: string, label: string, x: string, y: string, show?: [string, string]) => {
    if (x !== y) out.push({ field, label, primary: show?.[0] ?? x, second: show?.[1] ?? y });
  };
  diff("isScheme", "Is this a scheme?", String(a.isScheme), String(b.isScheme), [a.isScheme ? "yes" : "no", b.isScheme ? "yes" : "no"]);
  if (!a.isScheme || !b.isScheme) return out;
  diff("validFrom", "Starts", a.validFrom.value ?? "not stated", b.validFrom.value ?? "not stated");
  diff("validTo", "Ends", a.validTo.value ?? "not stated", b.validTo.value ?? "not stated");
  diff("channels", "Outlets", channelsKey(a.channels.value), channelsKey(b.channels.value), [
    a.channels.value.join(", ") || "all",
    b.channels.value.join(", ") || "all",
  ]);
  diff("basis", "Counted per", a.basis.value, b.basis.value, [BASIS_LABEL[a.basis.value], BASIS_LABEL[b.basis.value]]);
  diff("measure", "Slabs measured in", a.measure.value, b.measure.value);
  diff("slabs", "Slabs", slabsKey(a.slabs), slabsKey(b.slabs), [
    a.slabs.map(slabText).join("; ") || "none",
    b.slabs.map(slabText).join("; ") || "none",
  ]);
  diff("caseSizes", "Case sizes", casesKey(a.caseSizes), casesKey(b.caseSizes), [
    a.caseSizes.map((c) => `${c.product}: ${c.units}`).join("; ") || "none",
    b.caseSizes.map((c) => `${c.product}: ${c.units}`).join("; ") || "none",
  ]);
  diff("capPerRetailer", "Cap per retailer", String(a.capPerRetailer.value ?? "none"), String(b.capPerRetailer.value ?? "none"));
  diff("allProducts", "Whole range?", String(a.products.allProducts), String(b.products.allProducts), [
    a.products.allProducts ? "yes" : "no",
    b.products.allProducts ? "yes" : "no",
  ]);
  return out;
}

/* ---------- 3. The circular's own worked examples ---------- */

export interface ExampleCheck {
  quote: string;
  expected: number;
  computed: number | null;
  ok: boolean | null; // null when the example does not give enough numbers to check
  note: string;
}

export function checkExamples(r: SchemeReading, slabs: Slab[] = r.slabs, measure: Measure = r.measure.value): ExampleCheck[] {
  return r.workedExamples.map((ex) => {
    const base = { quote: ex.quote, expected: ex.expectedBenefit };
    const mv = measure === "value" ? ex.value : ex.quantity;
    if (mv === null) return { ...base, computed: null, ok: null, note: "The example does not give the quantity it is based on." };
    const { index } = pickSlab(slabs, mv);
    if (index === null) return finish(base, 0, "Our reading gives no slab for this example.");
    const s = slabs[index];
    let computed: number | null = null;
    if (s.benefitType === "percent") computed = ex.value === null ? null : (ex.value * s.benefitValue) / 100;
    else if (s.benefitType === "per_unit") computed = measure === "units" && ex.quantity !== null ? ex.quantity * s.benefitValue : null;
    else if (s.benefitType === "per_case") computed = measure === "cases" && ex.quantity !== null ? Math.floor(ex.quantity) * s.benefitValue : null;
    else if (s.benefitType === "free_units")
      computed = ex.quantity !== null && s.perEvery ? Math.floor(ex.quantity / s.perEvery) * s.benefitValue : null;
    else computed = s.benefitValue;
    if (computed === null) return { ...base, computed: null, ok: null, note: "The example does not give enough numbers to recompute it." };
    return finish(base, computed, "");
  });
}

function finish(base: { quote: string; expected: number }, computed: number, note: string): ExampleCheck {
  const ok = Math.abs(computed - base.expected) <= 1;
  return { ...base, computed: Math.round(computed * 100) / 100, ok, note: note || (ok ? "Matches the circular's own example." : "Does not match the circular's own example.") };
}

/* ---------- 4. Rule draft the person edits ---------- */

export interface RuleDraft {
  schemeCode: string | null;
  brand: string | null;
  title: string;
  validFrom: string | null;
  validTo: string | null;
  channels: string[];
  basis: Basis;
  measure: Measure;
  slabs: Slab[];
  capPerRetailer: number | null;
  claimDeadline: string | null;
  products: SchemeReading["products"];
  caseSizes: SchemeReading["caseSizes"];
}

/**
 * A slab whose own quote lies inside a part the reading marked as impossible to calculate (a display
 * payment, a bundle) comes from that part. The person is told it is left out of the claim, so it is.
 */
function fromUnsupportedPart(s: Slab, unsupported: SchemeReading["unsupported"]): boolean {
  if (s.quote.replace(/[^\p{L}\p{N}]+/gu, "").length < 12) return false;
  return unsupported.some((u) => u.quote.trim() !== "" && quoteFound(s.quote, u.quote));
}

export function draftFromReading(r: SchemeReading): RuleDraft {
  return {
    schemeCode: r.schemeCode.value,
    brand: r.brand.value,
    title: r.title,
    validFrom: r.validFrom.value,
    validTo: r.validTo.value,
    channels: r.channels.value,
    basis: r.basis.value,
    measure: r.measure.value,
    slabs: r.slabs.filter((s) => !fromUnsupportedPart(s, r.unsupported)).sort((a, b) => a.min - b.min),
    capPerRetailer: r.capPerRetailer.value,
    claimDeadline: r.claimDeadline.value,
    products: r.products,
    caseSizes: r.caseSizes,
  };
}

/** Takes one field's value from the second reading, when the person decides it read better. */
export function takeFromSecond(draft: RuleDraft, field: string, second: SchemeReading): RuleDraft {
  const s = draftFromReading(second);
  switch (field) {
    case "validFrom":
      return { ...draft, validFrom: s.validFrom };
    case "validTo":
      return { ...draft, validTo: s.validTo };
    case "channels":
      return { ...draft, channels: s.channels };
    case "basis":
      return { ...draft, basis: s.basis };
    case "measure":
      return { ...draft, measure: s.measure };
    case "slabs":
      return { ...draft, slabs: s.slabs };
    case "caseSizes":
      return { ...draft, caseSizes: s.caseSizes };
    case "capPerRetailer":
      return { ...draft, capPerRetailer: s.capPerRetailer };
    case "allProducts":
      return { ...draft, products: { ...draft.products, allProducts: s.products.allProducts } };
    default:
      return draft;
  }
}

/* ---------- 5. Products in the register vs the circular ---------- */

export interface RegisterProduct {
  key: string;
  name: string;
  code: string | null;
  caseSize: number | null;
  lines: number;
}

export function listProducts(lines: SalesLine[]): RegisterProduct[] {
  const map = new Map<string, RegisterProduct & { sizes: Set<number> }>();
  for (const l of lines) {
    const key = productKey(l.productCode, l.productName);
    const p = map.get(key) ?? { key, name: l.productName, code: l.productCode, caseSize: null, lines: 0, sizes: new Set<number>() };
    p.lines += 1;
    if (l.caseSize) p.sizes.add(l.caseSize);
    map.set(key, p);
  }
  return [...map.values()]
    .map(({ sizes, ...p }) => ({ ...p, caseSize: sizes.size === 1 ? [...sizes][0] : null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function decideProducts(
  scope: SchemeReading["products"],
  caseSizes: SchemeReading["caseSizes"],
  products: RegisterProduct[],
): ProductDecision[] {
  const codeEq = (a: string, b: string | null) => !!b && a.trim().toUpperCase() === b.trim().toUpperCase();
  return products.map((p) => {
    // Use the circular's case size only when it points to one size: a combo pack matches each of its parts.
    const sizes = new Set(caseSizes.filter((c) => nameMatches(c.product, p.name)).map((c) => c.units));
    const circularCase = sizes.size === 1 ? [...sizes][0] : null;
    const caseSize = p.caseSize ?? circularCase;
    const exCode = scope.excludeCodes.find((c) => codeEq(c, p.code));
    if (exCode) return { ...pick(p), caseSize, included: false, why: `Excluded by the circular (code ${exCode})` };
    const exName = scope.excludeNames.find((n) => nameMatches(n, p.name));
    if (exName) return { ...pick(p), caseSize, included: false, why: `Excluded by the circular ("${exName}")` };
    const inCode = scope.includeCodes.find((c) => codeEq(c, p.code));
    if (inCode) return { ...pick(p), caseSize, included: true, why: `Code ${inCode} is listed` };
    const inName = scope.includeNames.find((n) => nameMatches(n, p.name));
    if (inName) return { ...pick(p), caseSize, included: true, why: `Matches "${inName}"` };
    if (scope.allProducts) return { ...pick(p), caseSize, included: true, why: "Scheme covers the whole range" };
    return { ...pick(p), caseSize, included: false, why: "Not mentioned in the circular" };
  });
}

const pick = (p: RegisterProduct) => ({ key: p.key, name: p.name, code: p.code });

/* ---------- 6. Approval ---------- */

export function approveRule(draft: RuleDraft, products: ProductDecision[]): ApprovedRule | { error: string } {
  if (!draft.validFrom || !draft.validTo) return { error: "Enter the scheme's start and end dates." };
  if (draft.validFrom > draft.validTo) return { error: "The scheme ends before it starts." };
  if (draft.slabs.length === 0) return { error: "The rule has no slabs." };
  return {
    schemeCode: draft.schemeCode,
    brand: draft.brand,
    title: draft.title,
    validFrom: draft.validFrom,
    validTo: draft.validTo,
    channels: draft.channels,
    basis: draft.basis,
    measure: draft.measure,
    slabs: draft.slabs,
    capPerRetailer: draft.capPerRetailer,
    claimDeadline: draft.claimDeadline,
    products,
  };
}
