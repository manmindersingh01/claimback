import { describe, expect, it } from "vitest";
import { canonicalChannel, formatRupees, nameMatches, parseDate, parseNumber, quoteFound } from "./normalize";
import { checkExamples, compareReadings, decideProducts, draftFromReading } from "./rule";
import type { SchemeReading } from "./types";

describe("parseNumber", () => {
  it("reads Indian formats", () => {
    expect(parseNumber("1,23,456.50")).toBe(123456.5);
    expect(parseNumber("₹ 4,600")).toBe(4600);
    expect(parseNumber("Rs. 1,200.00")).toBe(1200);
    expect(parseNumber("(250.00)")).toBe(-250);
    expect(parseNumber("1,500.00 Dr")).toBe(1500);
    expect(parseNumber(42)).toBe(42);
    expect(parseNumber("abc")).toBeNull();
    expect(parseNumber("")).toBeNull();
  });
});

describe("parseDate", () => {
  it("reads the formats seen in registers and circulars", () => {
    expect(parseDate("01-Nov-26")).toBe("2026-11-01");
    expect(parseDate("1st November, 2026")).toBe("2026-11-01");
    expect(parseDate("05/11/2026")).toBe("2026-11-05");
    expect(parseDate("05/11/2026", "MDY")).toBe("2026-05-11");
    expect(parseDate("2026-11-30")).toBe("2026-11-30");
    expect(parseDate(46327)).toBe("2026-11-01"); // Excel serial date
    expect(parseDate("31-11-2026")).toBeNull();
  });
});

describe("product names", () => {
  it("matches pack sizes written differently", () => {
    expect(nameMatches("Body Lotion 100ml", "ZENVIO BODY LOTION 100 ML")).toBe(true);
    expect(nameMatches("Body Lotion 100ml", "ZENVIO BODY LOTION 1000 ML")).toBe(false);
    expect(nameMatches("Face Wash 50 gm", "Zenvio Face Wash 50g Trial")).toBe(true);
    expect(nameMatches("Dishwash Gel 1 Ltr", "ZENVIO DISHWASH GEL 1L")).toBe(true);
  });
});

describe("channels and money", () => {
  it("canonicalises channel names", () => {
    expect(canonicalChannel("General Trade")).toBe("GT");
    expect(canonicalChannel("modern trade")).toBe("MT");
  });
  it("reads channel names the way circulars write them", () => {
    // A circular saying "GT outlets only" must match a register that says "General Trade".
    expect(canonicalChannel("GT outlets")).toBe("GT");
    expect(canonicalChannel("general_trade")).toBe("GT");
    expect(canonicalChannel("GT outlets only")).toBe("GT");
    expect(canonicalChannel("Kirana stores")).toBe("GT");
    expect(canonicalChannel("Modern Trade outlets")).toBe("MT");
    expect(canonicalChannel("Wholesale outlets")).toBe("WHOLESALE");
    expect(canonicalChannel("Chemist shops")).toBe("CHEMIST");
  });
  it("formats rupees the Indian way", () => {
    expect(formatRupees(184320)).toBe("₹1,84,320.00");
  });
});

describe("quoteFound", () => {
  const source = "Scheme valid from 1st  November, 2026 to 30th November 2026 for GT outlets only.\nSlab: 5 - 9 cases: 2%";
  it("ignores spacing and punctuation but not words or digits", () => {
    expect(quoteFound("valid from 1st November 2026", source)).toBe(true);
    expect(quoteFound("5-9 cases: 2%", source)).toBe(true);
    expect(quoteFound("5-9 cases: 3%", source)).toBe(false);
    expect(quoteFound("valid from 1st November ... GT outlets only", source)).toBe(true);
    expect(quoteFound("", source)).toBe(false);
  });
});

function reading(over: Partial<SchemeReading> = {}): SchemeReading {
  return {
    isScheme: true,
    notSchemeReason: "",
    title: "Winter Care",
    schemeCode: { value: "ZHC/NOV26/014", quote: "" },
    brand: { value: "Zenvio", quote: "" },
    validFrom: { value: "2026-11-01", quote: "" },
    validTo: { value: "2026-11-30", quote: "" },
    channels: { value: ["GT"], quote: "" },
    products: {
      allProducts: false,
      includeCodes: [],
      includeNames: ["Body Lotion 100ml", "Body Lotion 200ml"],
      excludeCodes: [],
      excludeNames: ["Body Lotion Combo"],
      quote: "",
    },
    basis: { value: "invoice", quote: "" },
    measure: { value: "cases", quote: "" },
    caseSizes: [
      { product: "Body Lotion 100ml", units: 48, quote: "" },
      { product: "Body Lotion 200ml", units: 24, quote: "" },
    ],
    slabs: [
      { min: 5, max: 9, benefitType: "percent", benefitValue: 2, perEvery: null, quote: "" },
      { min: 10, max: null, benefitType: "percent", benefitValue: 3, perEvery: null, quote: "" },
    ],
    capPerRetailer: { value: null, quote: "" },
    claimDeadline: { value: "2026-12-31", quote: "" },
    conditions: [],
    unsupported: [],
    questions: [],
    workedExamples: [{ quantity: 6, value: 23040, expectedBenefit: 460.8, quote: "" }],
    ...over,
  };
}

describe("rule checks", () => {
  it("recomputes the circular's worked example", () => {
    expect(checkExamples(reading())[0]).toMatchObject({ ok: true, computed: 460.8 });
    const wrong = reading({ slabs: [{ min: 5, max: null, benefitType: "percent", benefitValue: 3, perEvery: null, quote: "" }] });
    expect(checkExamples(wrong)[0].ok).toBe(false);
  });

  it("flags where two readings disagree", () => {
    const other = reading({ validTo: { value: "2026-11-25", quote: "" } });
    const d = compareReadings(reading(), other);
    expect(d.map((x) => x.field)).toEqual(["validTo"]);
  });

  it("matches circular products to register products, exclusions first", () => {
    const decisions = decideProducts(reading().products, reading().caseSizes, [
      { key: "a", name: "ZENVIO BODY LOTION 100 ML", code: "ZBL100", caseSize: null, lines: 1 },
      { key: "b", name: "ZENVIO BODY LOTION 400 ML", code: "ZBL400", caseSize: null, lines: 1 },
      { key: "c", name: "ZENVIO BODY LOTION COMBO 100ML+200ML", code: "ZBLC", caseSize: null, lines: 1 },
    ]);
    expect(decisions.map((d) => d.included)).toEqual([true, false, false]);
    expect(decisions[0].caseSize).toBe(48);
    expect(decisions[2].why).toMatch(/Excluded/);
  });

  it("does not give a combo pack the case size of one of its parts", () => {
    // "Body Lotion 100ml" and "Body Lotion 200ml" both match the combo's name, so its case size is unknown.
    const [combo] = decideProducts(reading().products, reading().caseSizes, [
      { key: "c", name: "ZENVIO BODY LOTION COMBO 100ML+200ML", code: "ZBLC", caseSize: null, lines: 1 },
    ]);
    expect(combo.caseSize).toBeNull();
  });

  it("leaves out a slab that comes from the part the rule card cannot calculate", () => {
    // A visibility payment read both as "cannot be calculated" and as a flat Rs 500 slab must not be paid.
    const visibility = "Retailers who maintain a Zenvio shelf strip with a minimum of 12 facings of Body Lotion and Face Wash during November 2026 will get Rs. 500 per month.";
    const r = reading({
      slabs: [
        { min: 12, max: null, benefitType: "flat", benefitValue: 500, perEvery: null, quote: "minimum of 12 facings of Body Lotion and Face Wash during November 2026 will get Rs. 500 per month" },
        { min: 10, max: null, benefitType: "percent", benefitValue: 3, perEvery: null, quote: "10 cases and above 3%" },
      ],
      unsupported: [{ text: "Visibility payment for a shelf strip", quote: visibility }],
    });
    expect(draftFromReading(r).slabs.map((s) => s.benefitValue)).toEqual([3]);
    expect(draftFromReading(reading()).slabs).toHaveLength(2);
  });
});
