"use client";

import * as XLSX from "xlsx";
import type { ApprovedRule, ClaimResult, CompareResult, SchemeReading } from "../types";
import { describeSlab, lineKey } from "../engine";
import { BASIS_LABEL } from "../rule";
import { formatDate, formatPaise } from "../normalize";

const VERDICT_LABEL: Record<string, string> = {
  ok: "Correct",
  under: "Under-claimed",
  over: "Over-claimed",
  not_eligible: "Not eligible",
  missed: "Missed",
  duplicate: "Duplicate",
  not_in_register: "Not in register",
};
export const verdictLabel = (v: string) => VERDICT_LABEL[v] ?? v;

/** The circular's conditions without their own closing full stops, ready to join with "; ". */
const conditionTexts = (reading: SchemeReading) => reading.conditions.map((c) => c.text.trim().replace(/[\s.;]+$/, "")).filter(Boolean);

/** The claim file a distributor sends with the claim: one line per earning invoice or retailer, with the evidence. */
export function downloadClaimFile(rule: ApprovedRule, result: ClaimResult, compare: CompareResult | null, reading: SchemeReading) {
  const wb = XLSX.utils.book_new();
  const earning = result.groups.filter((g) => g.benefitPaise > 0);
  const slabQuotes = rule.slabs.map((s) => s.quote).filter(Boolean);

  const summary: (string | number)[][] = [
    ["ClaimBack - scheme claim"],
    [],
    ["Scheme", rule.title],
    ["Reference", rule.schemeCode ?? ""],
    ["Company", rule.brand ?? ""],
    ["Period", `${formatDate(rule.validFrom)} to ${formatDate(rule.validTo)}`],
    ["Counted per", BASIS_LABEL[rule.basis]],
    ["Slabs", rule.slabs.map((s) => describeSlab(s, rule.measure)).join("; ")],
    ["Outlets", rule.channels.length ? rule.channels.join(", ") : "All"],
    ["Products", rule.products.filter((p) => p.included).map((p) => p.name).join(", ")],
    ["Claim amount (Rs)", result.totalPaise / 100],
    ["Earning " + (rule.basis === "retailer_period" ? "retailers" : rule.basis === "invoice" ? "invoices" : "invoice lines"), earning.length],
    ["Claim by", rule.claimDeadline ? formatDate(rule.claimDeadline) : "Not stated"],
    ["Circular says", slabQuotes.join(" / ")],
    ["Documents to attach", conditionTexts(reading).join("; ") || "None stated"],
  ];
  const s1 = XLSX.utils.aoa_to_sheet(summary);
  s1["!cols"] = [{ wch: 22 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, s1, "Summary");

  const claimRows = earning.map((g) => ({
    [rule.basis === "retailer_period" ? "Retailer" : "Invoice"]: rule.basis === "retailer_period" ? g.retailer : g.invoiceNos.join(", "),
    Retailer: g.retailer,
    Units: g.units,
    Cases: g.cases === null ? "" : Math.round(g.cases * 100) / 100,
    "Value before GST (Rs)": Math.round(g.value * 100) / 100,
    Slab: g.slabIndex === null ? "" : describeSlab(rule.slabs[g.slabIndex], rule.measure),
    "Claim (Rs)": g.benefitPaise / 100,
    "How it was worked out": g.explanation,
    "Register rows": g.rows.join(", "),
  }));
  const s2 = XLSX.utils.json_to_sheet(claimRows);
  s2["!cols"] = [{ wch: 18 }, { wch: 26 }, { wch: 8 }, { wch: 8 }, { wch: 16 }, { wch: 34 }, { wch: 11 }, { wch: 90 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, s2, "Claim");

  if (compare) {
    const s3 = XLSX.utils.json_to_sheet(
      compare.rows.map((r) => ({
        Result: verdictLabel(r.verdict),
        [rule.basis === "retailer_period" ? "Retailer" : "Invoice"]: r.label,
        "Claimed (Rs)": r.claimedPaise === null ? "" : r.claimedPaise / 100,
        "Scheme gives (Rs)": r.computedPaise / 100,
        "Difference (Rs)": r.differencePaise / 100,
        Why: r.reason,
        "Claim sheet rows": r.claimRows.join(", "),
      })),
    );
    s3["!cols"] = [{ wch: 16 }, { wch: 18 }, { wch: 12 }, { wch: 15 }, { wch: 14 }, { wch: 110 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, s3, "Check vs filed claim");
  }

  const inScheme = new Set(rule.products.filter((p) => p.included).map((p) => p.key));
  const notCounted = result.lines
    .filter((l) => !l.eligible && inScheme.has(lineKey(l.line)))
    .map((l) => ({
      Row: l.line.row,
      Invoice: l.line.invoiceNo,
      Date: l.line.date,
      Retailer: l.line.retailer,
      Product: l.line.productName,
      Units: l.line.units,
      "Value (Rs)": l.line.taxableValue,
      Why: l.reason ?? "",
    }));
  if (notCounted.length) {
    const s4 = XLSX.utils.json_to_sheet(notCounted);
    s4["!cols"] = [{ wch: 6 }, { wch: 16 }, { wch: 11 }, { wch: 26 }, { wch: 36 }, { wch: 7 }, { wch: 11 }, { wch: 70 }];
    XLSX.utils.book_append_sheet(wb, s4, "Scheme lines not counted");
  }

  const safe = (rule.schemeCode ?? rule.title).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  XLSX.writeFile(wb, `claimback-${safe || "claim"}.xlsx`);
}

export function coverNote(rule: ApprovedRule, result: ClaimResult, reading: SchemeReading): string {
  const earning = result.groups.filter((g) => g.benefitPaise > 0);
  const invoices = new Set(earning.flatMap((g) => g.invoiceNos)).size;
  const retailers = new Set(earning.map((g) => g.retailer)).size;
  const docs = conditionTexts(reading);
  return [
    `Subject: Claim under ${rule.schemeCode ? `${rule.schemeCode} ` : ""}${rule.title} (${formatDate(rule.validFrom)} to ${formatDate(rule.validTo)})`,
    "",
    "Dear Sir/Madam,",
    "",
    `Please find attached our claim of ${formatPaise(result.totalPaise)} under ${rule.schemeCode ? `scheme ${rule.schemeCode}` : "the scheme"} (${rule.title}), covering ${invoices} invoice${invoices === 1 ? "" : "s"} to ${retailers} retailer${retailers === 1 ? "" : "s"}.`,
    "",
    "Each line of the attached file shows the invoice, the quantity counted, the slab applied and how the amount was worked out, with the clause of the circular it relies on.",
    ...(docs.length ? ["", `As the circular requires, we are also sending: ${docs.join("; ")}.`] : []),
    "",
    "Kindly issue the credit note at the earliest.",
    "",
    "Regards,",
  ].join("\n");
}
