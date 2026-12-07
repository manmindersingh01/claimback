import type {
  ApprovedRule,
  ClaimGroup,
  ClaimResult,
  GroupStatus,
  LineCheck,
  ProductDecision,
  SalesLine,
  Slab,
} from "./types";
import {
  canonicalChannel,
  formatDate,
  formatQty,
  formatRupees,
  productKey,
  retailerKey,
  toPaise,
} from "./normalize";

/*
 * The claim engine. Pure code, no model: given an approved rule and the sales register,
 * it decides which lines count, groups them the way the scheme counts them, picks the slab
 * and works out the benefit. Every number it produces comes with a sentence saying why.
 */

const EPS = 1e-9;

export function measureLabel(measure: ApprovedRule["measure"]): string {
  return measure === "units" ? "units" : measure === "cases" ? "cases" : "value";
}

export function describeSlab(slab: Slab, measure: ApprovedRule["measure"]): string {
  const fmt = (n: number) => (measure === "value" ? formatRupees(n) : `${formatQty(n)} ${measureLabel(measure)}`);
  const range =
    slab.max === null
      ? slab.min <= 0
        ? "any quantity"
        : `${fmt(slab.min)} and above`
      : `${fmt(slab.min)} to ${fmt(slab.max)}`;
  return `${range}: ${describeBenefit(slab)}`;
}

export function describeBenefit(slab: Slab): string {
  switch (slab.benefitType) {
    case "percent":
      return `${slab.benefitValue}% of value before GST`;
    case "per_unit":
      return `${formatRupees(slab.benefitValue)} per unit`;
    case "per_case":
      return `${formatRupees(slab.benefitValue)} per full case`;
    case "free_units":
      return `${formatQty(slab.benefitValue)} free for every ${formatQty(slab.perEvery ?? 0)} bought`;
    case "flat":
      return `flat ${formatRupees(slab.benefitValue)}`;
  }
}

/** Picks the highest slab the quantity reaches. Above the top slab's stated maximum earns nothing. */
export function pickSlab(slabs: Slab[], measureValue: number): { index: number | null; status: GroupStatus } {
  const ordered = slabs.map((s, i) => ({ s, i })).sort((a, b) => a.s.min - b.s.min);
  let found: { s: Slab; i: number } | null = null;
  for (const o of ordered) if (measureValue + EPS >= o.s.min) found = o;
  if (!found) return { index: null, status: "below_slab" };
  const top = ordered[ordered.length - 1];
  if (found === top && top.s.max !== null && measureValue > top.s.max + EPS) return { index: null, status: "above_slab" };
  return { index: found.i, status: "earned" };
}

function benefitFor(
  slab: Slab,
  g: { units: number; cases: number | null; value: number },
): { rupees: number; freeUnits: number | null; formula: string } {
  switch (slab.benefitType) {
    case "percent":
      return {
        rupees: (g.value * slab.benefitValue) / 100,
        freeUnits: null,
        formula: `${slab.benefitValue}% of ${formatRupees(g.value)}`,
      };
    case "per_unit":
      return {
        rupees: g.units * slab.benefitValue,
        freeUnits: null,
        formula: `${formatQty(g.units)} units x ${formatRupees(slab.benefitValue)}`,
      };
    case "per_case": {
      const full = Math.floor((g.cases ?? 0) + EPS);
      return {
        rupees: full * slab.benefitValue,
        freeUnits: null,
        formula: `${formatQty(full)} full cases x ${formatRupees(slab.benefitValue)}`,
      };
    }
    case "free_units": {
      const per = slab.perEvery ?? 0;
      if (per <= 0) return { rupees: 0, freeUnits: 0, formula: "free-goods rule has no 'for every' quantity" };
      const free = Math.floor(g.units / per + EPS) * slab.benefitValue;
      const rate = g.units > 0 ? g.value / g.units : 0;
      return {
        rupees: free * rate,
        freeUnits: free,
        formula: `${formatQty(free)} free units x ${formatRupees(rate)} billing rate`,
      };
    }
    case "flat":
      return { rupees: slab.benefitValue, freeUnits: null, formula: `flat ${formatRupees(slab.benefitValue)}` };
  }
}

export function lineKey(line: SalesLine): string {
  return productKey(line.productCode, line.productName);
}

function checkLine(line: SalesLine, rule: ApprovedRule, products: Map<string, ProductDecision>): string | null {
  const p = products.get(lineKey(line));
  if (!p || !p.included) return p?.why || "Product not in this scheme";
  if (line.units <= 0) return "Zero or negative quantity (sales return?)";
  if (line.date < rule.validFrom) return `Billed ${formatDate(line.date)}, before the scheme started (${formatDate(rule.validFrom)})`;
  if (line.date > rule.validTo) return `Billed ${formatDate(line.date)}, after the scheme ended (${formatDate(rule.validTo)})`;
  if (rule.channels.length > 0 && line.channel) {
    const allowed = rule.channels.map(canonicalChannel);
    if (!allowed.includes(canonicalChannel(line.channel)))
      return `Sold to a ${line.channel} outlet; the scheme is for ${rule.channels.join(", ")} only`;
  }
  return null;
}

function caseSizeOf(line: SalesLine, products: Map<string, ProductDecision>): number | null {
  return line.caseSize ?? products.get(lineKey(line))?.caseSize ?? null;
}

const needsCases = (rule: ApprovedRule) =>
  rule.measure === "cases" || rule.slabs.some((s) => s.benefitType === "per_case");

export function checkClaims(rule: ApprovedRule, lines: SalesLine[]): ClaimResult {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const products = new Map(rule.products.map((p) => [p.key, p]));

  if (!rule.validFrom || !rule.validTo) blockers.push("The scheme dates are missing.");
  if (rule.slabs.length === 0) blockers.push("The rule has no slabs, so there is nothing to calculate.");
  if (rule.slabs.some((s) => s.benefitType === "free_units" && !(s.perEvery && s.perEvery > 0)))
    blockers.push("A free-goods slab does not say how many units must be bought.");

  const checks: LineCheck[] = lines.map((line) => {
    const reason = checkLine(line, rule, products);
    return { line, eligible: reason === null, reason };
  });
  const eligible = checks.filter((c) => c.eligible).map((c) => c.line);

  if (needsCases(rule)) {
    const missing = new Set<string>();
    for (const l of eligible) if (!caseSizeOf(l, products)) missing.add(l.productName);
    if (missing.size > 0)
      blockers.push(`Case size missing for: ${[...missing].join(", ")}. Enter it before calculating.`);
  }
  if (rule.channels.length > 0) {
    // An outlet limit that no outlet type in the register meets is almost always a misread one
    // ("all retail outlets" read as the channel "retail"). Stop it rather than return a silent zero.
    const allowed = new Set(rule.channels.map(canonicalChannel));
    const seen = new Map<string, string>();
    for (const l of lines) if (l.channel?.trim() && !seen.has(canonicalChannel(l.channel))) seen.set(canonicalChannel(l.channel), l.channel.trim());
    if (seen.size > 0 && ![...seen.keys()].some((c) => allowed.has(c)))
      blockers.push(
        `None of the outlet types in the register (${[...seen.values()].join(", ")}) is one the scheme names (${rule.channels.join(", ")}). Check the outlets in step 1; leave them empty if the scheme is for all outlets.`,
      );
  }
  if (rule.channels.length > 0 && lines.length > 0 && lines.every((l) => !l.channel))
    warnings.push(
      `The scheme is for ${rule.channels.join(", ")} outlets only, but the register has no channel column, so outlet type was not checked.`,
    );

  if (blockers.length > 0) return { groups: [], lines: checks, totalPaise: 0, blockers, warnings };

  // Group the eligible lines the way the scheme counts them.
  const buckets = new Map<string, SalesLine[]>();
  for (const l of eligible) {
    const key =
      rule.basis === "invoice_line"
        ? `${l.invoiceNo}#${l.row}`
        : rule.basis === "invoice"
          ? l.invoiceNo
          : l.retailerCode?.trim() || retailerKey(l.retailer);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(l);
    else buckets.set(key, [l]);
  }

  const groups: ClaimGroup[] = [];
  for (const [key, ls] of buckets) {
    const units = ls.reduce((a, l) => a + l.units, 0);
    const value = ls.reduce((a, l) => a + l.taxableValue, 0);
    const sizes = ls.map((l) => caseSizeOf(l, products));
    const cases = sizes.every((s) => s && s > 0)
      ? ls.reduce((a, l, i) => a + l.units / (sizes[i] as number), 0)
      : null;
    const measureValue = rule.measure === "units" ? units : rule.measure === "cases" ? (cases ?? 0) : value;
    const { index, status } = pickSlab(rule.slabs, measureValue);
    const invoiceNos = [...new Set(ls.map((l) => l.invoiceNo))];
    const label =
      rule.basis === "invoice_line"
        ? `${ls[0].invoiceNo} - ${ls[0].productName}`
        : rule.basis === "invoice"
          ? ls[0].invoiceNo
          : ls[0].retailer;
    const counted =
      rule.measure === "value"
        ? formatRupees(value)
        : rule.measure === "cases"
          ? `${formatQty(Math.round((cases ?? 0) * 100) / 100)} cases (${formatQty(units)} units)`
          : `${formatQty(units)} units`;

    let benefitPaise = 0;
    let freeUnits: number | null = null;
    let explanation: string;
    if (index === null) {
      const lowest = [...rule.slabs].sort((a, b) => a.min - b.min)[0];
      const top = [...rule.slabs].sort((a, b) => b.min - a.min)[0];
      explanation =
        status === "below_slab"
          ? `${counted} do not reach the lowest slab (${describeSlab(lowest, rule.measure)})`
          : `${counted} go past the highest slab, which stops at ${rule.measure === "value" ? formatRupees(top.max ?? 0) : `${formatQty(top.max ?? 0)} ${measureLabel(rule.measure)}`}`;
    } else {
      const slab = rule.slabs[index];
      const b = benefitFor(slab, { units, cases, value });
      benefitPaise = toPaise(b.rupees);
      freeUnits = b.freeUnits;
      explanation = `${counted} reach the slab "${describeSlab(slab, rule.measure)}", so ${b.formula} = ${formatRupees(benefitPaise / 100)}`;
    }

    groups.push({
      key,
      basis: rule.basis,
      label,
      retailer: ls[0].retailer,
      invoiceNos,
      rows: ls.map((l) => l.row),
      units,
      cases,
      value,
      measureValue,
      slabIndex: index,
      benefitPaise,
      freeUnits,
      cappedFromPaise: null,
      status,
      explanation,
    });
  }

  if (rule.capPerRetailer !== null && rule.capPerRetailer >= 0) applyCap(groups, toPaise(rule.capPerRetailer));

  groups.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  const totalPaise = groups.reduce((a, g) => a + g.benefitPaise, 0);
  return { groups, lines: checks, totalPaise, blockers, warnings };
}

/** Caps each retailer's total benefit, scaling their groups down in proportion. */
function applyCap(groups: ClaimGroup[], capPaise: number) {
  const byRetailer = new Map<string, ClaimGroup[]>();
  for (const g of groups) {
    const k = retailerKey(g.retailer);
    const list = byRetailer.get(k);
    if (list) list.push(g);
    else byRetailer.set(k, [g]);
  }
  for (const list of byRetailer.values()) {
    const total = list.reduce((a, g) => a + g.benefitPaise, 0);
    if (total <= capPaise) continue;
    let assigned = 0;
    const earning = list.filter((g) => g.benefitPaise > 0);
    earning.forEach((g, i) => {
      const share = i === earning.length - 1 ? capPaise - assigned : Math.floor((g.benefitPaise * capPaise) / total);
      assigned += share;
      g.cappedFromPaise = g.benefitPaise;
      g.explanation += `; capped at ${formatRupees(capPaise / 100)} per retailer, so ${formatRupees(share / 100)}`;
      g.benefitPaise = share;
    });
  }
}
