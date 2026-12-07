import { describe, expect, it } from "vitest";
import { issuesFor } from "./review";
import type { CircularAnalysis } from "./server/circular";
import type { SchemeReading, Slab } from "./types";

// Both models can misread a slab the same way, with a quote that is really in the circular.
// The words of the slab's own quote must then stop the rule before it drives money.

function analysis(slab: Omit<Slab, "perEvery"> & { perEvery?: number | null }): CircularAnalysis {
  const primary = {
    isScheme: true,
    slabs: [{ perEvery: null, ...slab }],
    questions: [],
    unsupported: [],
  } as unknown as SchemeReading;
  return {
    mode: "single",
    source: { kind: "text", transcribed: false, text: "", name: "c.txt" },
    primary,
    second: primary,
    secondError: null,
    quoteChecks: [],
    rejected: [],
    disagreements: [],
    examples: [],
    usage: [],
  };
}

const titles = (a: CircularAnalysis) => issuesFor(a).map((i) => i.title);

describe("issuesFor: slab quote against how the slab is paid", () => {
  it("flags 'Rs 4 per unit' read as a flat amount", () => {
    const a = analysis({ min: 0, max: null, benefitType: "flat", benefitValue: 4, quote: "a flat discount of Rs. 4 per unit will be given on Zenvio Face Wash 100 g and 150 g" });
    expect(titles(a)).toEqual(['Slab 1: the circular says "per unit", but the rule pays flat Rs 4']);
  });

  it("flags 'Rs 15 per case' read as a percentage", () => {
    const a = analysis({ min: 10, max: null, benefitType: "percent", benefitValue: 15, quote: "Rs. 15 per case discount on Zenvio Detergent Powder 1 kg for 10 cases and above" });
    expect(titles(a)).toEqual(['Slab 1: the circular says "per case", but the rule pays 15%']);
  });

  it("stays quiet when the quote and the benefit agree", () => {
    expect(titles(analysis({ min: 0, max: null, benefitType: "per_unit", benefitValue: 4, quote: "Rs. 4 per unit" }))).toEqual([]);
    expect(titles(analysis({ min: 5, max: 9, benefitType: "percent", benefitValue: 2, quote: "5 to 9 cases 2%" }))).toEqual([]);
    expect(titles(analysis({ min: 0, max: null, benefitType: "per_case", benefitValue: 15, quote: "Rs. 15 per case" }))).toEqual([]);
    expect(
      titles(analysis({ min: 0, max: null, benefitType: "free_units", benefitValue: 1, perEvery: 12, quote: "For every 12 pcs billed in an invoice line, 1 pc is to be given free" })),
    ).toEqual([]);
  });
});

describe("issuesFor: a slab row that pays several amounts", () => {
  it("flags a row with other rupee amounts, and two slabs over one range", () => {
    const row = { min: 70, max: null, benefitType: "per_unit" as const, benefitValue: 450, quote: "Slab A | 70 | Rs. 450/- | Rs. 250/- | Rs. 200/-" };
    expect(titles(analysis(row))).toContain("Slab 1: its row also lists Rs 250, Rs 200");
  });
  it("does not flag clean rows", () => {
    expect(titles(analysis({ min: 20, max: 49, benefitType: "per_unit", benefitValue: 50, quote: "20 – 49 Pcs | 50" }))).toEqual([]);
    expect(titles(analysis({ min: 5, max: 9, benefitType: "percent", benefitValue: 2, quote: "5 to 9 cases | 2%" }))).toEqual([]);
    expect(titles(analysis({ min: 100000, max: 299999.99, benefitType: "percent", benefitValue: 2, quote: "Min 1 lakh & less than 3 lakhs 2%" }))).toEqual([]);
  });
});
