import { z } from "zod";

/*
 * Two kinds of types live here.
 * 1. SchemeReading: what the model reads out of a circular. Every field that drives money carries
 *    a verbatim quote, so code can check the model did not invent it.
 * 2. Engine types: plain records the deterministic code works on. The model never touches these.
 */

const quote = (what: string) =>
  z
    .string()
    .describe(
      `The exact words from the circular that state ${what}, copied character for character. Empty string if the circular does not say it.`,
    );

export const BENEFIT_TYPES = ["percent", "per_unit", "per_case", "free_units", "flat"] as const;
export const BASES = ["invoice_line", "invoice", "retailer_period"] as const;
export const MEASURES = ["units", "cases", "value"] as const;

export type BenefitType = (typeof BENEFIT_TYPES)[number];
export type Basis = (typeof BASES)[number];
export type Measure = (typeof MEASURES)[number];

export const SlabSchema = z.object({
  min: z
    .number()
    .describe(
      "Lowest quantity or value that earns this slab (inclusive), in the scheme's measure. 0 if there is no threshold.",
    ),
  max: z
    .number()
    .nullable()
    .describe("Highest quantity or value in this slab (inclusive). null if open-ended, e.g. '10 cases and above'."),
  benefitType: z
    .enum(BENEFIT_TYPES)
    .describe(
      "percent: % of the value before GST. per_unit / per_case: rupees per unit or per full case. free_units: free units for every `perEvery` units bought. flat: fixed rupees once per line, invoice or retailer that reaches the slab.",
    ),
  benefitValue: z
    .number()
    .describe("The number for benefitType: 2 for 2%, 4 for Rs 4 per unit, 1 for '1 free', 500 for a flat Rs 500."),
  perEvery: z
    .number()
    .nullable()
    .describe("Only for free_units: units that must be bought to earn benefitValue free units ('buy 12 get 1' gives 12). null otherwise."),
  quote: quote("this slab and its benefit"),
});
export type Slab = z.infer<typeof SlabSchema>;

export const SchemeReadingSchema = z.object({
  isScheme: z
    .boolean()
    .describe("false if the document is not a trade scheme, for example a price list, a greeting or a general notice."),
  notSchemeReason: z.string().describe("If isScheme is false, one sentence saying what the document is. Otherwise empty."),
  title: z.string().describe("Short name of the scheme as the circular calls it."),
  schemeCode: z.object({ value: z.string().nullable(), quote: quote("the scheme or circular reference number") }),
  brand: z.object({ value: z.string().nullable(), quote: quote("the company or brand issuing the scheme") }),
  validFrom: z.object({ value: z.string().nullable().describe("YYYY-MM-DD"), quote: quote("the start date") }),
  validTo: z.object({ value: z.string().nullable().describe("YYYY-MM-DD"), quote: quote("the end date") }),
  channels: z.object({
    value: z
      .array(z.string())
      .describe("Outlet types the scheme is limited to, e.g. 'GT' (general trade, kirana) or 'MT' (modern trade). Empty if not limited."),
    quote: quote("which outlets or channels qualify"),
  }),
  products: z.object({
    allProducts: z.boolean().describe("true only if the circular covers the brand's entire range."),
    includeCodes: z.array(z.string()).describe("Product codes the circular lists as included."),
    includeNames: z
      .array(z.string())
      .describe("Included products, one entry per pack size, written as product name plus pack size without the brand, e.g. 'Body Lotion 100ml'."),
    excludeCodes: z.array(z.string()).describe("Product codes the circular excludes."),
    excludeNames: z
      .array(z.string())
      .describe("Excluded products or kinds of product, written the same way, e.g. 'Body Lotion Combo' or 'Face Wash 50g'."),
    quote: quote("which products are included and excluded"),
  }),
  basis: z.object({
    value: z
      .enum(BASES)
      .describe(
        "Where the slab is counted. invoice_line: each product line on an invoice on its own. invoice: all scheme products on one invoice or bill added together. retailer_period: each retailer's total over the scheme period (a target).",
      ),
    quote: quote("how the quantity is counted (per bill, per invoice, per month)"),
  }),
  measure: z.object({
    value: z
      .enum(MEASURES)
      .describe("What the slabs count: units (pieces or packs), cases (cartons) or value (rupees before GST)."),
    quote: quote("the unit the slabs are written in"),
  }),
  caseSizes: z
    .array(
      z.object({
        product: z.string().describe("Product name plus pack size, written like includeNames."),
        units: z.number().describe("Units in one case."),
        quote: quote("this case size"),
      }),
    )
    .describe("Case sizes the circular states. Empty if none."),
  slabs: z
    .array(SlabSchema)
    .describe("Slabs in increasing order. A scheme with one rate and no threshold has one slab with min 0."),
  capPerRetailer: z.object({
    value: z.number().nullable().describe("Maximum rupees of benefit per retailer, if stated."),
    quote: quote("the cap"),
  }),
  claimDeadline: z.object({
    value: z.string().nullable().describe("YYYY-MM-DD"),
    quote: quote("the last date to submit the claim"),
  }),
  conditions: z
    .array(z.object({ text: z.string(), quote: quote("this condition") }))
    .describe("Conditions that cannot be checked from a sales register, such as photo proof or retailer registration."),
  unsupported: z
    .array(z.object({ text: z.string(), quote: quote("this part") }))
    .describe(
      "Parts of the scheme the rule card cannot express: combo offers across different products, display or visibility payments, incremental slabs, price-drop compensation, damage claims, or a percentage on a base other than value before GST.",
    ),
  questions: z
    .array(z.string())
    .describe("Things the circular leaves unclear or contradicts, as short questions a distributor's accountant can answer."),
  workedExamples: z
    .array(
      z.object({
        quantity: z.number().nullable().describe("Quantity in the scheme's measure (units or cases), if the example gives it."),
        value: z.number().nullable().describe("Rupee value before GST that the example uses, if given."),
        expectedBenefit: z.number().describe("Benefit the example says is earned: rupees, or free units for free_units schemes."),
        quote: quote("the example"),
      }),
    )
    .describe("Worked examples of the benefit that the circular itself gives. Empty if none."),
});
export type SchemeReading = z.infer<typeof SchemeReadingSchema>;

/**
 * What the model is asked to return. Same as SchemeReadingSchema, except "counted per" and "measured in" may be
 * null (or an unexpected word) when a scheme does not say or does not fit; toReading turns that into a value the
 * person must confirm instead of failing the whole reading.
 */
export const SchemeReadingModelSchema = SchemeReadingSchema.extend({
  basis: z.object({
    value: z
      .string()
      .nullable()
      .describe("One of: invoice_line (each product line on its own), invoice (all scheme products on one bill added together), retailer_period (each retailer's total over the scheme period). null if the circular does not say."),
    quote: quote("how the quantity is counted (per bill, per invoice, per month)"),
  }),
  measure: z.object({
    value: z.string().nullable().describe("One of: units, cases, value. null if the circular does not say."),
    quote: quote("the unit the slabs are written in"),
  }),
});

export function toReading(m: z.infer<typeof SchemeReadingModelSchema>): SchemeReading {
  const basis = (BASES as readonly string[]).includes(m.basis.value ?? "") ? (m.basis.value as Basis) : null;
  const measure = (MEASURES as readonly string[]).includes(m.measure.value ?? "") ? (m.measure.value as Measure) : null;
  return {
    ...m,
    // An unknown value gets a placeholder with no quote, which the review lists as "no sentence backs this".
    basis: basis ? { value: basis, quote: m.basis.quote } : { value: "invoice", quote: "" },
    measure: measure ? { value: measure, quote: m.measure.quote } : { value: "value", quote: "" },
  };
}

/* ---------------- Engine records ---------------- */

export interface SalesLine {
  row: number; // 1-based row in the uploaded sheet, kept as evidence
  invoiceNo: string;
  date: string; // YYYY-MM-DD
  retailer: string;
  retailerCode: string | null;
  channel: string | null;
  productCode: string | null;
  productName: string;
  units: number;
  taxableValue: number; // rupees before GST
  caseSize: number | null;
}

export interface ClaimRow {
  row: number;
  invoiceNo: string | null;
  retailer: string | null;
  product: string | null;
  amount: number; // rupees
}

/** One product found in the register, and whether the approved rule covers it. */
export interface ProductDecision {
  key: string;
  name: string;
  code: string | null;
  included: boolean;
  why: string;
  caseSize: number | null;
}

/** The rule after a person has approved it. This, not the model's reading, drives the money. */
export interface ApprovedRule {
  schemeCode: string | null;
  brand: string | null;
  title: string;
  validFrom: string;
  validTo: string;
  channels: string[]; // empty = all outlets
  basis: Basis;
  measure: Measure;
  slabs: Slab[];
  capPerRetailer: number | null;
  claimDeadline: string | null;
  products: ProductDecision[];
}

export interface LineCheck {
  line: SalesLine;
  eligible: boolean;
  reason: string | null; // why it does not count, when eligible is false
}

export type GroupStatus = "earned" | "below_slab" | "above_slab";

export interface ClaimGroup {
  key: string;
  basis: Basis;
  label: string;
  retailer: string;
  invoiceNos: string[];
  rows: number[];
  units: number;
  cases: number | null;
  value: number;
  measureValue: number;
  slabIndex: number | null;
  benefitPaise: number;
  freeUnits: number | null;
  cappedFromPaise: number | null;
  status: GroupStatus;
  explanation: string;
}

export interface ClaimResult {
  groups: ClaimGroup[];
  lines: LineCheck[];
  totalPaise: number;
  blockers: string[]; // problems that make the result unusable until fixed
  warnings: string[];
}

export type Verdict = "ok" | "under" | "over" | "not_eligible" | "missed" | "duplicate" | "not_in_register";

export interface CompareRow {
  key: string;
  label: string;
  retailer: string | null;
  claimedPaise: number | null;
  computedPaise: number;
  differencePaise: number; // computed minus claimed
  verdict: Verdict;
  reason: string;
  claimRows: number[];
}

export interface CompareResult {
  rows: CompareRow[];
  computedPaise: number;
  claimedPaise: number;
  missedPaise: number; // money the distributor did not claim but is owed
  atRiskPaise: number; // money claimed that the brand should reject
}
