import { describe, expect, it } from "vitest";
import { citePage, foreignPart, joinPages, joinPagesWithSections, numberInQuote, numbersIn, pageSections, type SchemeScope, type SchemeStart, type SourcePage } from "./cite";
import { enforceCitations } from "./rule";
import { quoteFound } from "./normalize";
import type { SchemeReading } from "./types";

// All text here is made up. It mimics common circular layouts, not any one company's documents.

describe("numbers in quotes", () => {
  it("reads Indian amounts", () => {
    expect(numbersIn("Upto ₹ 4.99 Lacs | 3.0%")).toEqual(expect.arrayContaining([4.99, 499000, 3]));
    expect(numbersIn("₹ 1 Crore")).toEqual(expect.arrayContaining([1, 10000000]));
    expect(numbersIn("Rs. 10,00,000")).toContain(1000000);
    expect(numbersIn("Rs.4,00,000 | 3.00% | Rs.12,000")).toEqual([400000, 3, 12000]);
    expect(numbersIn("discount of .5% on No.12")).toEqual([0.5, 12]);
  });
  it("matches with a little slack, and off by one only for counts", () => {
    expect(numberInQuote(499000, "Upto ₹ 4.99 Lacs")).toBe(true);
    expect(numberInQuote(200001, "monthly sale > 2 lakhs", true)).toBe(true);
    expect(numberInQuote(3, "20 – 49 Pcs | 50")).toBe(false);
  });
});

describe("page citations", () => {
  const pages = [
    { n: 3, text: "Monthly Base Offer\nCN @ 3.5% on all Kitchen Appliances" },
    { n: 4, text: "Mixer Grinder Slab Scheme\nMixer Grinder 500W | 20 – 49 Pcs | 50" },
  ];
  it("finds the page a quote is on", () => {
    expect(citePage("CN @ 3.5% on all Kitchen Appliances", pages)).toBe(3);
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
    title: "Mixer Grinder Slab Scheme",
    schemeCode: q(null),
    brand: q(null),
    validFrom: q("2026-09-01", "Sep 2026"),
    validTo: q(null),
    channels: { value: [], quote: "" },
    products: { allProducts: false, includeCodes: [], includeNames: ["Mixer Grinder 500W"], excludeCodes: [], excludeNames: [], quote: "Mixer Grinder 500W" },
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
const slab = (min: number, max: number | null, value: number, quote: string) => ({ min, max, benefitType: "per_unit" as const, benefitValue: value, perEvery: null, quote });

describe("enforceCitations", () => {
  const source = "Mixer Grinder Slab Scheme\nMixer Grinder 500W | 20 – 49 Pcs | 50\n>= 50 Pcs | 100\nMaximum payout per retailer: Rs. 500";

  it("keeps cited slabs and rejects invented, wrong-number and zero ones", () => {
    const { reading: out, rejected } = enforceCitations(
      reading([slab(20, 49, 50, "20 – 49 Pcs | 50"), slab(50, null, 100, ">= 50 Pcs | 100"), slab(50, null, 150, ">= 50 Pcs | 100"), slab(100, null, 200, "100 pcs and above Rs 200"), slab(0, 19, 0, "Mixer Grinder")]),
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

describe("each scheme's part of a shared page", () => {
  // One page, two schemes, then terms that apply to both.
  const page: SourcePage = {
    n: 7,
    text: [
      "Dealer Offers - October",
      "Festive Offer on Fans",
      "Flat 3% on all ceiling fans",
      "Kettle Slab Scheme",
      "Qty | Rs per pc",
      "50 | 10",
      "100 | 15",
      "Terms: valid 1 Oct 2026 to 31 Oct 2026",
    ].join("\n"),
  };
  const starts: SchemeStart[] = [
    { key: "A", title: "Festive Offer on Fans", page: 7, lastPage: 7, quote: "Festive Offer on Fans", ownBlock: true },
    { key: "B", title: "Kettle Slab Scheme", page: 7, lastPage: 7, quote: "Kettle Slab Scheme", ownBlock: true },
  ];
  const scope = (self: string, pages: SourcePage[], s: SchemeStart[]): SchemeScope => ({
    self,
    sections: pageSections(pages, s),
    titles: Object.fromEntries(s.map((x) => [x.key, x.title])),
  });

  it("divides a page at each heading's line; text above the first heading is shared", () => {
    const sections = pageSections([page], starts);
    expect(sections.map((s) => [s.owners.join(","), page.text.slice(s.start, s.end).split("\n")[0]])).toEqual([
      ["", "Dealer Offers - October"],
      ["A", "Festive Offer on Fans"],
      ["B", "Kettle Slab Scheme"],
    ]);
  });

  it("finds a quote that sits only in another scheme's part", () => {
    expect(foreignPart("50 | 10", [page], scope("A", [page], starts))).toEqual({ page: 7, owners: ["B"] });
    expect(foreignPart("50 | 10", [page], scope("B", [page], starts))).toBeNull();
    expect(foreignPart("Flat 3% on all ceiling fans", [page], scope("B", [page], starts))).toEqual({ page: 7, owners: ["A"] });
    expect(foreignPart("Dealer Offers - October", [page], scope("B", [page], starts))).toBeNull();
  });

  it("does not take sides when headings share a line (columns side by side)", () => {
    const side: SourcePage = { n: 2, text: "Fans Offer | Kettle Offer\n2% | Rs 10 per pc" };
    const s2: SchemeStart[] = [
      { key: "A", title: "Fans Offer", page: 2, lastPage: 2, quote: "Fans Offer", ownBlock: true },
      { key: "B", title: "Kettle Offer", page: 2, lastPage: 2, quote: "Kettle Offer", ownBlock: true },
    ];
    expect(foreignPart("Rs 10 per pc", [side], scope("A", [side], s2))).toBeNull();
  });

  it("carries a scheme onto the next page until another heading", () => {
    const p1: SourcePage = { n: 1, text: "Water Purifier Growth Scheme\nGrowth over last year | Payout" };
    const p2: SourcePage = { n: 2, text: "10% | 1%\n20% | 2%\nGeyser Offer\nRs 100 per geyser" };
    const s3: SchemeStart[] = [
      { key: "A", title: "Water Purifier Growth Scheme", page: 1, lastPage: 2, quote: "Water Purifier Growth Scheme", ownBlock: true },
      { key: "B", title: "Geyser Offer", page: 2, lastPage: 2, quote: "Geyser Offer", ownBlock: true },
    ];
    expect(foreignPart("20% | 2%", [p1, p2], scope("B", [p1, p2], s3))).toEqual({ page: 2, owners: ["A"] });
    expect(foreignPart("20% | 2%", [p1, p2], scope("A", [p1, p2], s3))).toBeNull();
    expect(foreignPart("Rs 100 per geyser", [p1, p2], scope("A", [p1, p2], s3))).toEqual({ page: 2, owners: ["B"] });
  });

  it("rejects a slab borrowed from the scheme next to it, and keeps the scheme's own", () => {
    const own = { ...reading([slab(0, null, 3, "Flat 3% on all ceiling fans"), slab(50, 99, 10, "50 | 10")]) };
    const { reading: out, rejected } = enforceCitations(own, joinPages([page]), [page], scope("A", [page], starts));
    expect(out.slabs.map((s) => s.quote)).toEqual(["Flat 3% on all ceiling fans"]);
    expect(rejected.find((r) => r.label === "Slab")?.reason).toBe('those words are in the part of page 7 that belongs to another scheme, "Kettle Slab Scheme"');
  });

  it("lets schemes split out of one shared table quote all of it", () => {
    // A money column and a gift column in one table, listed as two schemes; the gift one is headed by a table row.
    const t: SourcePage = { n: 5, text: "Grooming Target Scheme\n| Target | Monthly CN | Gift |\n| upto 49,999 | 3% | |\n| 50,000 | 3% | Steam Iron |\nKettle Offer\nRs 20 per kettle" };
    const s5: SchemeStart[] = [
      { key: "M", title: "Grooming Target Scheme", page: 5, lastPage: 5, quote: "Grooming Target Scheme", ownBlock: true },
      { key: "G", title: "Grooming Target Scheme - Gifts", page: 5, lastPage: 5, quote: "| upto 49,999 | 3% | |", ownBlock: false },
      { key: "K", title: "Kettle Offer", page: 5, lastPage: 5, quote: "Kettle Offer", ownBlock: true },
    ];
    expect(foreignPart("50,000 | 3%", [t], scope("M", [t], s5))).toBeNull();
    expect(foreignPart("Grooming Target Scheme", [t], scope("G", [t], s5))).toBeNull();
    expect(foreignPart("50,000 | 3%", [t], scope("K", [t], s5))).toEqual({ page: 5, owners: ["M", "G"] });
  });

  it("lets a table's first row start a block when the scheme list says so", () => {
    const t: SourcePage = { n: 9, text: "Lighting Offers\n| Base Slab | ALL RANGE |\n| Flat | 3.5% |\nScheme: Aug to Sep\n| Slab Qty | Rs / Pc |\n| 500 | 10 |\n| 1000 | 15 |" };
    const s9: SchemeStart[] = [
      { key: "A", title: "All range flat", page: 9, lastPage: 9, quote: "| Base Slab | ALL RANGE |", ownBlock: true },
      { key: "B", title: "Downlighter slabs", page: 9, lastPage: 9, quote: "| Slab Qty | Rs / Pc |", ownBlock: true },
    ];
    expect(foreignPart("500 | 10", [t], scope("A", [t], s9))).toEqual({ page: 9, owners: ["B"] });
    expect(foreignPart("Flat | 3.5%", [t], scope("A", [t], s9))).toBeNull();
  });

  it("never lets a row further down a table start a block, even if the scheme list says so", () => {
    const t: SourcePage = { n: 6, text: "Product | Rate\nFans | 2%\nKettles | 3%" };
    const s6: SchemeStart[] = [
      { key: "F", title: "Fans", page: 6, lastPage: 6, quote: "Fans | 2%", ownBlock: true },
      { key: "K", title: "Kettles", page: 6, lastPage: 6, quote: "Kettles | 3%", ownBlock: true },
    ];
    expect(pageSections([t], s6).map((x) => x.owners)).toEqual([[]]);
    expect(foreignPart("Kettles | 3%", [t], scope("F", [t], s6))).toBeNull();
  });

  it("accepts a quote copied as a column heading line and a row line, and places it by the row", () => {
    const t: SourcePage = { n: 8, text: "North\n| Month | Storage | Instant |\n| Aug | 10.00% | 15.00% |\nSouth\n| Month | Storage | Instant |\n| Aug | 12.00% | 16.00% |" };
    expect(quoteFound("Storage\nAug | 12.00%", t.text)).toBe(true);
    const s8: SchemeStart[] = [
      { key: "N", title: "North", page: 8, lastPage: 8, quote: "North", ownBlock: true },
      { key: "S", title: "South", page: 8, lastPage: 8, quote: "South", ownBlock: true },
    ];
    expect(foreignPart("Storage\nAug | 12.00%", [t], scope("S", [t], s8))).toBeNull();
    expect(foreignPart("Storage\nAug | 12.00%", [t], scope("N", [t], s8))).toEqual({ page: 8, owners: ["S"] });
  });

  it("places a heading written with a PDF ligature, and at the start of a line rather than in a title", () => {
    const lig: SourcePage = { n: 3, text: "Festive Offer on Fans\nFlat 3% on all ceiling fans\nPro\uFB01t Booster Scheme\n50 pcs | Rs 10" };
    const s3: SchemeStart[] = [
      { key: "A", title: "Festive Offer on Fans", page: 3, lastPage: 3, quote: "Festive Offer on Fans", ownBlock: true },
      { key: "P", title: "Profit Booster Scheme", page: 3, lastPage: 3, quote: "Profit Booster Scheme", ownBlock: true },
    ];
    expect(foreignPart("50 pcs | Rs 10", [lig], scope("P", [lig], s3))).toBeNull();
    expect(foreignPart("50 pcs | Rs 10", [lig], scope("A", [lig], s3))).toEqual({ page: 3, owners: ["P"] });

    const mid: SourcePage = { n: 4, text: "November offers: Retailer Scheme\nDealer Scheme\nDealer: 2% on all\nRetailer Scheme\n10 pcs | Rs 5" };
    const s4: SchemeStart[] = [
      { key: "R", title: "Retailer Scheme", page: 4, lastPage: 4, quote: "Retailer Scheme", ownBlock: true },
      { key: "D", title: "Dealer Scheme", page: 4, lastPage: 4, quote: "Dealer Scheme", ownBlock: true },
    ];
    expect(foreignPart("10 pcs | Rs 5", [mid], scope("R", [mid], s4))).toBeNull();
    expect(foreignPart("Dealer: 2% on all", [mid], scope("R", [mid], s4))).toEqual({ page: 4, owners: ["D"] });
  });

  it("does not divide a page whose headings cannot all be placed", () => {
    const s9: SchemeStart[] = [
      { key: "A", title: "Festive Offer on Fans", page: 7, lastPage: 7, quote: "Festive Offer on Fans", ownBlock: true },
      { key: "X", title: "Heading only in the text layer", page: 7, lastPage: 7, quote: "Not on the page copy", ownBlock: true },
    ];
    expect(pageSections([page], s9)).toEqual([{ page: 7, start: 0, end: page.text.length, owners: [], heading: false }]);
  });

  it("places a quote in parts by every place its last part appears, across pages", () => {
    const both: SourcePage = { n: 2, text: "Slabs for both offers: Qty | Rs per pc\nFan Offer\n50 | 10\nLight Offer\n50 | 10\n100 | 20" };
    const s2: SchemeStart[] = [
      { key: "F", title: "Fan Offer", page: 2, lastPage: 2, quote: "Fan Offer", ownBlock: true },
      { key: "L", title: "Light Offer", page: 2, lastPage: 2, quote: "Light Offer", ownBlock: true },
    ];
    expect(foreignPart("Qty | Rs per pc\n50 | 10", [both], scope("L", [both], s2))).toBeNull();

    const p1: SourcePage = { n: 1, text: "Fan Offer\nQty | Rs per pc\n50 | 10" };
    const p2: SourcePage = { n: 2, text: "Light Offer\n75 | 20" };
    const s12: SchemeStart[] = [
      { key: "F", title: "Fan Offer", page: 1, lastPage: 1, quote: "Fan Offer", ownBlock: true },
      { key: "L", title: "Light Offer", page: 2, lastPage: 2, quote: "Light Offer", ownBlock: true },
    ];
    expect(foreignPart("Qty | Rs per pc\n75 | 20", [p1, p2], scope("F", [p1, p2], s12))).toEqual({ page: 2, owners: ["L"] });
  });

  it("shows the readers where each scheme's part begins", () => {
    const text = joinPagesWithSections([page], scope("A", [page], starts));
    expect(text).toContain('=== The scheme you are reading starts here: "Festive Offer on Fans" ===\nFestive Offer on Fans');
    expect(text).toContain('=== Another scheme starts here: "Kettle Slab Scheme". It is not the scheme you are reading ===\nKettle Slab Scheme');
    expect(text.startsWith("=== Page 7 ===\nDealer Offers - October")).toBe(true);
  });
});
