import { describe, expect, it } from "vitest";
import { checkClaims } from "./engine";
import { compareClaims } from "./compare";
import { productKey } from "./normalize";
import type { ApprovedRule, ClaimRow, SalesLine } from "./types";

const BL = { code: "ZBL200", name: "ZENVIO BODY LOTION 200 ML" };
const OTHER = { code: "ZTP100", name: "ZENVIO TOOTHPASTE 100 G" };

const rule: ApprovedRule = {
  schemeCode: "T1",
  brand: "Zenvio",
  title: "Test",
  validFrom: "2026-11-01",
  validTo: "2026-11-30",
  channels: [],
  basis: "invoice",
  measure: "cases",
  slabs: [
    { min: 5, max: 9, benefitType: "percent", benefitValue: 2, perEvery: null, quote: "" },
    { min: 10, max: null, benefitType: "percent", benefitValue: 3, perEvery: null, quote: "" },
  ],
  capPerRetailer: null,
  claimDeadline: null,
  products: [
    { key: productKey(BL.code, BL.name), name: BL.name, code: BL.code, included: true, why: "listed", caseSize: 24 },
    { key: productKey(OTHER.code, OTHER.name), name: OTHER.name, code: OTHER.code, included: false, why: "Not mentioned in the circular", caseSize: 72 },
  ],
};

const l = (row: number, invoiceNo: string, cases: number, p = BL): SalesLine => ({
  row,
  invoiceNo,
  date: "2026-11-10",
  retailer: `Retailer ${invoiceNo}`,
  retailerCode: null,
  channel: null,
  productCode: p.code,
  productName: p.name,
  units: cases * 24,
  taxableValue: cases * 24 * 100,
  caseSize: null,
});

// Scheme gives: INV-1 6 cases -> 2% of 14,400 = 288; INV-2 10 cases -> 3% of 24,000 = 720;
// INV-3 6 cases -> 288; INV-4 toothpaste only -> 0; INV-5 6 cases -> 288 (not claimed).
const lines = [l(2, "INV-1", 6), l(3, "INV-2", 10), l(4, "INV-3", 6), l(5, "INV-4", 6, OTHER), l(6, "INV-5", 6)];

const claimed: ClaimRow[] = [
  { row: 2, invoiceNo: "INV-1", retailer: null, product: null, amount: 288 }, // ok
  { row: 3, invoiceNo: "INV-2", retailer: null, product: null, amount: 480 }, // under: claimed 2% instead of 3%
  { row: 4, invoiceNo: "INV-3", retailer: null, product: null, amount: 432 }, // over: claimed 3% instead of 2%
  { row: 5, invoiceNo: "INV-4", retailer: null, product: null, amount: 200 }, // not eligible
  { row: 6, invoiceNo: "INV-1", retailer: null, product: null, amount: 288 }, // duplicate of row 2
  { row: 7, invoiceNo: "INV-9", retailer: null, product: null, amount: 150 }, // not in the register
];

describe("compareClaims", () => {
  const result = checkClaims(rule, lines);
  const cmp = compareClaims(result, rule, claimed);
  const verdictOf = (label: string) => cmp.rows.filter((r) => r.label === label).map((r) => r.verdict);

  it("gives every line the right verdict", () => {
    expect(verdictOf("INV-1").sort()).toEqual(["duplicate", "ok"]);
    expect(verdictOf("INV-2")).toEqual(["under"]);
    expect(verdictOf("INV-3")).toEqual(["over"]);
    expect(verdictOf("INV-4")).toEqual(["not_eligible"]);
    expect(verdictOf("INV-5")).toEqual(["missed"]);
    expect(verdictOf("INV-9")).toEqual(["not_in_register"]);
  });

  it("adds up the money", () => {
    expect(cmp.computedPaise).toBe(158400); // 288 + 720 + 288 + 288
    expect(cmp.claimedPaise).toBe(183800); // 288 + 480 + 432 + 200 + 288 + 150
    expect(cmp.missedPaise).toBe(24000 + 28800); // INV-2 short by 240, INV-5 288 never claimed
    expect(cmp.atRiskPaise).toBe(14400 + 20000 + 28800 + 15000); // INV-3 over 144, INV-4 200, duplicate 288, INV-9 150
  });

  it("says why the toothpaste invoice does not count", () => {
    const row = cmp.rows.find((r) => r.label === "INV-4")!;
    expect(row.reason).toMatch(/Not mentioned in the circular/);
  });
});
