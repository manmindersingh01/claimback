import { describe, expect, it } from "vitest";
import { citePage, joinPages, numberInQuote, numbersIn } from "./cite";
import { enforceCitations } from "./rule";
import type { SchemeReading } from "./types";

describe("numbers in quotes", () => {
  it("reads Indian amounts", () => {
    expect(numbersIn("Upton ₹ 4.99 Lacs | 3.0%")).toEqual(expect.arrayContaining([4.99, 499000, 3]));
    expect(numbersIn("₹ 1 Crore")).toEqual(expect.arrayContaining([1, 10000000]));
    expect(numbersIn("Rs. 10,00,000")).toContain(1000000);
  });
  it("matches with a little slack, and off by one only for counts", () => {
    expect(numberInQuote(499000, "Upton ₹ 4.99 Lacs")).toBe(true);
    expect(numberInQuote(200001, "monthly sale > 2 lakhs", true)).toBe(true);
    expect(numberInQuote(3, "20 – 49 Pcs | 50")).toBe(false);
  });
});

describe("page citations", () => {
  const pages = [
    { n: 3, text: "Monthly Base scheme\nCN @ 3.5% on all Consumer Lighting Products" },
    { n: 4, text: "Rope Light Primary Scheme\n96, 120 & 144 LED Rope Light | 20 – 49 Pcs | 50" },
  ];
  it("finds the page a quote is on", () => {
    expect(citePage("CN @ 3.5% on all Consumer Lighting", pages)).toBe(3);
    expect(citePage("20 - 49 Pcs | 50", pages)).toBe(4);
    expect(citePage("Rs 100 per piece", pages)).toBeNull();
  });
  it("marks pages for the model", () => {
    expect(joinPages(pages)).toMatch(/^=== Page 3 ===\nMonthly/);
  });
});

function reading(slabs: SchemeReading["slabs"]): SchemeReading {
  const q = (value: string | null, quote = "") => ({ value, quote });
  return {
    isScheme: true,
    notSchemeReason: "",
    title: "Rope Light Primary Scheme",
    schemeCode: q(null),
    brand: q(null),
    validFrom: q("2025-09-01", "Sep 2026"),
    validTo: q(null),
    channels: { value: [], quote: "" },
    products: { allProducts: false, includeCodes: [], includeNames: ["LED Rope Light"], excludeCodes: [], excludeNames: [], quote: "96, 120 & 144 LED Rope Light" },
    basis: { value: "invoice", quote: "" },
    measure: { value: "units", quote: "" },
    caseSizes: [],
    slabs,
    capPerRetailer: { value: 1000, quote: "Maximum payout per retailer: Rs. 500" },
    claimDeadline: q(null),
    conditions: [],
    unsupported: [],
    questions: [],
    workedExamples: [],
  };
}

describe("enforceCitations", () => {
  const source = "Rope Light Primary Scheme\n96, 120 & 144 LED Rope Light | 20 – 49 Pcs | 50\n>= 50 Pcs | 100\nMaximum payout per retailer: Rs. 500";
  const slab = (min: number, max: number | null, value: number, quote: string) => ({ min, max, benefitType: "per_unit" as const, benefitValue: value, perEvery: null, quote });

  it("keeps cited slabs and rejects invented, wrong-number and zero ones", () => {
    const { reading: out, rejected } = enforceCitations(
      reading([slab(20, 49, 50, "20 – 49 Pcs | 50"), slab(50, null, 100, ">= 50 Pcs | 100"), slab(50, null, 150, ">= 50 Pcs | 100"), slab(100, null, 200, "100 pcs and above Rs 200"), slab(0, 19, 0, "Rope Light")]),
      source,
    );
    expect(out.slabs.map((s) => s.benefitValue)).toEqual([50, 100]);
    expect(rejected.map((r) => `${r.label}: ${r.reason}`)).toEqual([
      "Start date: the quoted words are not in the circular",
      "Slab: its numbers are not in the words it quotes",
      "Slab: the quoted words are not in the circular",
      "Slab: it pays nothing",
      "Cap per retailer: its numbers are not in the words it quotes",
    ]);
  });

  it("rejects a cap whose number is not the one quoted, and a date with a made-up quote", () => {
    const { reading: out } = enforceCitations(reading([]), source);
    expect(out.capPerRetailer.value).toBeNull();
    expect(out.validFrom.value).toBeNull();
  });
});
