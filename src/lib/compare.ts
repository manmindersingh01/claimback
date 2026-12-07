import type { ApprovedRule, ClaimResult, ClaimRow, CompareResult, CompareRow, Verdict } from "./types";
import { formatRupees, invoiceKey, retailerKey, toPaise } from "./normalize";

/*
 * Compares what was claimed with what the scheme actually gives.
 * Retailer-target schemes are compared per retailer; everything else per invoice.
 * Tolerance is one rupee, so rounding never shows up as a dispute.
 */

const TOLERANCE_PAISE = 100;

export function compareClaims(result: ClaimResult, rule: ApprovedRule, claimed: ClaimRow[]): CompareResult {
  const byRetailer = rule.basis === "retailer_period";
  const keyOf = (invoice: string | null, retailer: string | null) =>
    byRetailer ? (retailer ? retailerKey(retailer) : null) : invoice ? invoiceKey(invoice) : null;

  // What the scheme gives, per comparison key.
  const computed = new Map<string, { paise: number; label: string; retailer: string; why: string[] }>();
  for (const g of result.groups) {
    const keys = byRetailer ? [retailerKey(g.retailer)] : g.invoiceNos.map(invoiceKey);
    for (const k of keys) {
      const entry = computed.get(k) ?? { paise: 0, label: byRetailer ? g.retailer : g.invoiceNos[0], retailer: g.retailer, why: [] };
      // A group spans one invoice unless the basis is retailer_period, so the whole benefit belongs to this key.
      entry.paise += g.benefitPaise;
      entry.why.push(g.explanation);
      computed.set(k, entry);
    }
  }

  // Why lines in the register did not count, per comparison key.
  const registerReasons = new Map<string, { label: string; retailer: string; reasons: Set<string> }>();
  for (const c of result.lines) {
    const k = keyOf(c.line.invoiceNo, c.line.retailer);
    if (!k) continue;
    const entry = registerReasons.get(k) ?? {
      label: byRetailer ? c.line.retailer : c.line.invoiceNo,
      retailer: c.line.retailer,
      reasons: new Set<string>(),
    };
    if (c.reason) entry.reasons.add(c.reason);
    registerReasons.set(k, entry);
  }

  // Claimed amounts per key; exact repeats are duplicates.
  const seen = new Set<string>();
  const claimedByKey = new Map<string, { paise: number; rows: number[]; label: string; retailer: string | null }>();
  const rows: CompareRow[] = [];
  for (const c of claimed) {
    const k = keyOf(c.invoiceNo, c.retailer);
    const label = (byRetailer ? c.retailer : c.invoiceNo) ?? `row ${c.row}`;
    const paise = toPaise(c.amount);
    if (!k) {
      rows.push(row(`row:${c.row}`, label, c.retailer, paise, 0, "not_in_register", "The claim row has no invoice number or retailer, so it cannot be checked.", [c.row]));
      continue;
    }
    const fingerprint = `${k}|${(c.product ?? "").toLowerCase().trim()}|${paise}`;
    if (seen.has(fingerprint)) {
      rows.push(row(`dup:${c.row}`, label, c.retailer, paise, 0, "duplicate", "Same invoice, product and amount already claimed in an earlier row.", [c.row]));
      continue;
    }
    seen.add(fingerprint);
    const entry = claimedByKey.get(k) ?? { paise: 0, rows: [], label, retailer: c.retailer };
    entry.paise += paise;
    entry.rows.push(c.row);
    claimedByKey.set(k, entry);
  }

  const keys = new Set([...computed.keys(), ...claimedByKey.keys()]);
  for (const k of keys) {
    const got = computed.get(k);
    const asked = claimedByKey.get(k);
    const computedPaise = got?.paise ?? 0;
    if (!asked) {
      if (computedPaise > 0)
        rows.push(row(k, got!.label, got!.retailer, null, computedPaise, "missed", `Not claimed. ${got!.why.join("; ")}`, []));
      continue;
    }
    const label = got?.label ?? registerReasons.get(k)?.label ?? asked.label;
    const retailer = got?.retailer ?? registerReasons.get(k)?.retailer ?? asked.retailer;
    if (computedPaise === 0) {
      const inRegister = registerReasons.get(k);
      if (!inRegister) {
        rows.push(row(k, label, retailer, asked.paise, 0, "not_in_register", `${byRetailer ? "Retailer" : "Invoice"} not found in the sales register.`, asked.rows));
      } else {
        const why = [...inRegister.reasons, ...(got?.why ?? [])].join("; ") || "No line on it earns the scheme.";
        rows.push(row(k, label, retailer, asked.paise, 0, "not_eligible", why, asked.rows));
      }
      continue;
    }
    const diff = computedPaise - asked.paise;
    const verdict: Verdict = Math.abs(diff) <= TOLERANCE_PAISE ? "ok" : diff > 0 ? "under" : "over";
    const detail = got!.why.join("; ");
    const reason =
      verdict === "ok"
        ? detail
        : verdict === "under"
          ? `Claimed ${formatRupees(asked.paise / 100)}, scheme gives ${formatRupees(computedPaise / 100)}. ${detail}`
          : `Claimed ${formatRupees(asked.paise / 100)}, scheme gives only ${formatRupees(computedPaise / 100)}. ${detail}`;
    rows.push(row(k, label, retailer, asked.paise, computedPaise, verdict, reason, asked.rows));
  }

  const order: Record<Verdict, number> = { missed: 0, under: 1, not_eligible: 2, over: 3, duplicate: 4, not_in_register: 5, ok: 6 };
  rows.sort((a, b) => order[a.verdict] - order[b.verdict] || (a.label < b.label ? -1 : 1));

  const computedPaise = result.totalPaise;
  const claimedPaise = claimed.reduce((a, c) => a + toPaise(c.amount), 0);
  let missedPaise = 0;
  let atRiskPaise = 0;
  for (const r of rows) {
    if (r.verdict === "missed" || r.verdict === "under") missedPaise += r.differencePaise;
    if (r.verdict === "over") atRiskPaise += -r.differencePaise;
    if (r.verdict === "not_eligible" || r.verdict === "duplicate" || r.verdict === "not_in_register")
      atRiskPaise += r.claimedPaise ?? 0;
  }
  return { rows, computedPaise, claimedPaise, missedPaise, atRiskPaise };
}

function row(
  key: string,
  label: string,
  retailer: string | null,
  claimedPaise: number | null,
  computedPaise: number,
  verdict: Verdict,
  reason: string,
  claimRows: number[],
): CompareRow {
  return {
    key,
    label,
    retailer,
    claimedPaise,
    computedPaise,
    differencePaise: computedPaise - (claimedPaise ?? 0),
    verdict,
    reason,
    claimRows,
  };
}
