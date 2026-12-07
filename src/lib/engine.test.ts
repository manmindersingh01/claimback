import { describe, expect, it } from "vitest";
import { checkClaims, pickSlab } from "./engine";
import { productKey } from "./normalize";
import type { ApprovedRule, ProductDecision, SalesLine } from "./types";

// Every expected number below was worked out by hand, not by running the engine.

const BL200 = { code: "ZBL200", name: "ZENVIO BODY LOTION 200 ML" };
const COMBO = { code: "ZBLC", name: "ZENVIO BODY LOTION COMBO 100ML+200ML" };

function line(over: Partial<SalesLine> = {}): SalesLine {
  return {
    row: 1,
    invoiceNo: "INV-1",
    date: "2026-11-10",
    retailer: "Sai Kirana Stores",
    retailerCode: null,
    channel: "GT",
    productCode: BL200.code,
    productName: BL200.name,
    units: 72,
    taxableValue: 72 * 160,
    caseSize: null,
    ...over,
  };
}

function product(p: { code: string; name: string }, included = true, caseSize: number | null = 24): ProductDecision {
  return {
    key: productKey(p.code, p.name),
    name: p.name,
    code: p.code,
    included,
    why: included ? "listed" : "Excluded by the circular (\"Body Lotion Combo\")",
    caseSize,
  };
}

function rule(over: Partial<ApprovedRule> = {}): ApprovedRule {
  return {
    schemeCode: "T1",
    brand: "Zenvio",
    title: "Test scheme",
    validFrom: "2026-11-01",
    validTo: "2026-11-30",
    channels: ["GT"],
    basis: "invoice",
    measure: "cases",
    slabs: [
      { min: 5, max: 9, benefitType: "percent", benefitValue: 2, perEvery: null, quote: "" },
      { min: 10, max: null, benefitType: "percent", benefitValue: 3, perEvery: null, quote: "" },
    ],
    capPerRetailer: null,
    claimDeadline: null,
    products: [product(BL200), product(COMBO, false, 12)],
    ...over,
  };
}

describe("pickSlab", () => {
  const slabs = rule().slabs;
  it("picks the highest slab reached", () => {
    expect(pickSlab(slabs, 6)).toEqual({ index: 0, status: "earned" });
    expect(pickSlab(slabs, 10)).toEqual({ index: 1, status: "earned" });
    expect(pickSlab(slabs, 9.5)).toEqual({ index: 0, status: "earned" });
  });
  it("reports below and above", () => {
    expect(pickSlab(slabs, 4.99).status).toBe("below_slab");
    expect(pickSlab([slabs[0]], 12).status).toBe("above_slab");
  });
});

describe("checkClaims", () => {
  it("adds lines on one invoice together: 3 + 3 cases of 24 at Rs 160 = 6 cases, 2% of 23,040 = 460.80", () => {
    const r = checkClaims(rule(), [line({ row: 2 }), line({ row: 3 })]);
    expect(r.blockers).toEqual([]);
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0].cases).toBe(6);
    expect(r.groups[0].benefitPaise).toBe(46080);
    expect(r.totalPaise).toBe(46080);
  });

  it("moves to the 3% slab at 10 cases: 240 units x 160 = 38,400 -> 1,152.00", () => {
    const r = checkClaims(rule(), [line({ units: 240, taxableValue: 38400 })]);
    expect(r.groups[0].benefitPaise).toBe(115200);
  });

  it("gives nothing below the lowest slab", () => {
    const r = checkClaims(rule(), [line({ units: 108, taxableValue: 17280 })]); // 4.5 cases
    expect(r.groups[0].status).toBe("below_slab");
    expect(r.totalPaise).toBe(0);
  });

  it("explains lines outside the dates, excluded products and the wrong channel", () => {
    const r = checkClaims(rule(), [
      line({ row: 2, date: "2026-10-31" }),
      line({ row: 3, productCode: COMBO.code, productName: COMBO.name }),
      line({ row: 4, channel: "Modern Trade" }),
      line({ row: 5, units: -24, taxableValue: -3840 }),
    ]);
    const reasons = r.lines.map((l) => l.reason);
    expect(reasons[0]).toMatch(/before the scheme started/);
    expect(reasons[1]).toMatch(/Excluded by the circular/);
    expect(reasons[2]).toMatch(/scheme is for GT only/);
    expect(reasons[3]).toMatch(/negative quantity/);
    expect(r.totalPaise).toBe(0);
  });

  it("blocks the calculation when a case size is unknown", () => {
    const r = checkClaims(rule({ products: [product(BL200, true, null)] }), [line()]);
    expect(r.blockers[0]).toMatch(/Case size missing/);
    expect(r.groups).toEqual([]);
  });

  it("free goods per line: buy 12 get 1, 30 units at Rs 120 -> 2 free -> 240.00", () => {
    const shampoo = { code: "ZSH180", name: "ZENVIO SHAMPOO 180 ML" };
    const r = checkClaims(
      rule({
        basis: "invoice_line",
        measure: "units",
        channels: [],
        slabs: [{ min: 12, max: null, benefitType: "free_units", benefitValue: 1, perEvery: 12, quote: "" }],
        products: [product(shampoo, true, 36)],
      }),
      [line({ productCode: shampoo.code, productName: shampoo.name, units: 30, taxableValue: 3600 })],
    );
    expect(r.groups[0].freeUnits).toBe(2);
    expect(r.groups[0].benefitPaise).toBe(24000);
  });

  it("per-unit discount: 25 units x Rs 4 = 100.00", () => {
    const r = checkClaims(
      rule({
        basis: "invoice_line",
        measure: "units",
        slabs: [{ min: 0, max: null, benefitType: "per_unit", benefitValue: 4, perEvery: null, quote: "" }],
      }),
      [line({ units: 25, taxableValue: 4000 })],
    );
    expect(r.totalPaise).toBe(10000);
  });

  it("retailer targets on value with a cap of Rs 1,000", () => {
    const dish = { code: "ZDW500", name: "ZENVIO DISHWASH GEL 500 ML" };
    const r = checkClaims(
      rule({
        basis: "retailer_period",
        measure: "value",
        channels: [],
        capPerRetailer: 1000,
        slabs: [
          { min: 10000, max: 19999.99, benefitType: "percent", benefitValue: 1.5, perEvery: null, quote: "" },
          { min: 20000, max: null, benefitType: "percent", benefitValue: 2.5, perEvery: null, quote: "" },
        ],
        products: [product(dish, true, 24)],
      }),
      [
        line({ row: 2, invoiceNo: "A1", retailer: "Retailer A", productCode: dish.code, productName: dish.name, units: 60, taxableValue: 6000 }),
        line({ row: 3, invoiceNo: "A2", retailer: "Retailer A", productCode: dish.code, productName: dish.name, units: 60, taxableValue: 6000 }),
        line({ row: 4, invoiceNo: "B1", retailer: "Retailer B", productCode: dish.code, productName: dish.name, units: 500, taxableValue: 50000 }),
        line({ row: 5, invoiceNo: "C1", retailer: "Retailer C", productCode: dish.code, productName: dish.name, units: 80, taxableValue: 8000 }),
      ],
    );
    const by = Object.fromEntries(r.groups.map((g) => [g.retailer, g]));
    expect(by["Retailer A"].benefitPaise).toBe(18000); // 1.5% of 12,000
    expect(by["Retailer B"].benefitPaise).toBe(100000); // 2.5% of 50,000 = 1,250, capped to 1,000
    expect(by["Retailer B"].cappedFromPaise).toBe(125000);
    expect(by["Retailer C"].status).toBe("below_slab");
    expect(r.totalPaise).toBe(118000);
  });
});

describe("outlet limits the register cannot meet", () => {
  // 6 cases of 200 ml (144 units at Rs 160 = Rs 23,040) to a kirana, and the same to a supermarket.
  const lines = [
    line({ row: 1, channel: "General Trade", units: 144, taxableValue: 23040 }),
    line({ row: 2, invoiceNo: "INV-2", channel: "Modern Trade", units: 144, taxableValue: 23040 }),
  ];

  it("stops a limit that matches no outlet type in the register, instead of giving a silent zero", () => {
    // "for all retail outlets" read as the channel "retail" would otherwise turn every line away.
    const r = checkClaims(rule({ channels: ["retail"] }), lines);
    expect(r.totalPaise).toBe(0);
    expect(r.blockers).toEqual([
      'None of the outlet types in the register (General Trade, Modern Trade) is one the scheme names (retail). Check the outlets in step 1; leave them empty if the scheme is for all outlets.',
    ]);
  });

  it("accepts the circular's own wording of a channel the register has", () => {
    const r = checkClaims(rule({ channels: ["GT outlets"] }), lines);
    expect(r.blockers).toEqual([]);
    expect(r.totalPaise).toBe(46080); // only the kirana invoice: 2% of Rs 23,040 = Rs 460.80
  });
});
