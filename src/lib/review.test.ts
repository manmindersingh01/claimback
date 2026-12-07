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

describe("issuesFor: slabs that leave a gap", () => {
  const two = (firstMax: number, measure: "value" | "units") => {
    const a = analysis({ min: 0, max: firstMax, benefitType: "percent", benefitValue: 3, quote: "Upto 4.99 Lacs | 3.0%" });
    a.primary.slabs.push({ min: 500000, max: null, benefitType: "percent", benefitValue: 3, perEvery: null, quote: "5 Lacs | 3.0%" });
    (a.primary as { measure: unknown }).measure = { value: measure, quote: "" };
    return a;
  };
  it("flags a stretch that pays nothing", () => {
    expect(titles(two(499000, "value"))).toContain("Nothing is paid between Rs 4,99,000 and Rs 5,00,000");
  });
  it("stays quiet when one slab runs into the next", () => {
    expect(titles(two(499999, "value")).filter((t) => t.startsWith("Nothing is paid"))).toEqual([]);
  });
});

describe("issuesFor: a single-amount row used as the slab's end", () => {
  it("flags 'Rs.2,00,000 | 2.50%' read as 0 to 2,00,000", () => {
    expect(titles(analysis({ min: 0, max: 200000, benefitType: "percent", benefitValue: 2.5, quote: "Rs.2,00,000 | 2.50% | Rs.5,000" }))).toContain(
      "Slab 1: its row gives one amount, which the rule uses as where the slab ends",
    );
  });
  it("stays quiet when the row says up to, or gives both ends", () => {
    const t = (quote: string, min = 0) => titles(analysis({ min, max: 499000, benefitType: "percent", benefitValue: 3, quote })).filter((x) => x.includes("one amount"));
    expect(t("Upto Rs 4.99 Lacs | 3.0%")).toEqual([]);
    expect(t("Rs 1 lakh to Rs 4.99 lakh | 3%", 100000)).toEqual([]);
  });
});

describe("issuesFor: the reading against the scheme list", () => {
  const withSummary = (summary: string, value: number, neighbour = "500 pcs: Rs 10 per pc; 1000 pcs: Rs 15 per pc") => {
    const a = analysis({ min: 500, max: null, benefitType: "per_unit", benefitValue: value, quote: "500 | 10" });
    a.scheme = { id: "S1", title: "All range flat", firstPage: 9, lastPage: 9, summary, neighbours: [{ title: "Downlighter slabs", summary: neighbour }] };
    return titles(a).filter((t) => t.includes("scheme list"));
  };
  it("flags a slab paying what the list gives a scheme sharing the page", () => {
    expect(withSummary("Flat 3.5% on all range", 10)).toEqual(['Slab 1 pays Rs 10 per unit, which the scheme list gives to "Downlighter slabs", not to this scheme']);
  });
  it("stays quiet when the list gives this scheme the amount, or a range around it", () => {
    expect(withSummary("500 pcs: Rs 10 per pc", 10)).toEqual([]);
    expect(withSummary("Rs 5 to Rs 20 per pc by quantity", 10)).toEqual([]);
    expect(withSummary("Flat 3.5% on all range", 10, "Rs 25 per pc")).toEqual([]);
  });
});
