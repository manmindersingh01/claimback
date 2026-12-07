import { describe, expect, it } from "vitest";
import { coverNote } from "./exportClaim";
import type { ApprovedRule, ClaimResult, SchemeReading } from "../types";

const rule = {
  schemeCode: "ZHC/NOV26/014",
  title: "Winter Care Bonanza",
  validFrom: "2026-11-01",
  validTo: "2026-11-30",
} as ApprovedRule;
const result = { groups: [{ benefitPaise: 46080, invoiceNos: ["VTL/2611/0031"], retailer: "Sri Sai Kirana Stores" }], totalPaise: 46080 } as unknown as ClaimResult;

describe("coverNote", () => {
  it("lists the circular's conditions as one clean sentence, even when each ends with a full stop", () => {
    const reading = {
      conditions: [
        { text: "Retailer-signed invoice copies.", quote: "" },
        { text: "Item-wise sales register. Deadline 31 Dec 2026.", quote: "" },
      ],
    } as SchemeReading;
    const note = coverNote(rule, result, reading);
    expect(note).toContain("we are also sending: Retailer-signed invoice copies; Item-wise sales register. Deadline 31 Dec 2026.\n");
    expect(note).not.toMatch(/\.\.|\.;/);
  });
});
