/*
 * Generates ClaimBack's sample data. Everything is fictional and seeded, so reruns give identical files.
 *
 *  public/samples/  - what a user can load in the app: circulars (PDF, text, a WhatsApp screenshot),
 *                     a messy November sales register, and the claim sheet a clerk filed for Winter Care
 *  fixtures/answers.json - the answer key the eval checks against
 *
 * Expected claim totals come from the answer-key rules run through the claim engine. The engine itself
 * is checked separately against hand-worked numbers in src/lib/*.test.ts.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import * as XLSX from "xlsx";
import { checkClaims } from "../src/lib/engine";
import { listProducts } from "../src/lib/rule";
import type { ApprovedRule, ProductDecision, SalesLine, Slab } from "../src/lib/types";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "public", "samples");
const SRC = path.join(ROOT, "fixtures", "circulars");
const BUILD = path.join(ROOT, "fixtures", "build");
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
for (const d of [OUT, BUILD]) fs.mkdirSync(d, { recursive: true });

/* ---------- seeded randomness ---------- */

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261107);
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const chance = (p: number) => rand() < p;
const pickOne = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
const round2 = (n: number) => Math.round(n * 100) / 100;

/* ---------- catalogue and retailers (fictional) ---------- */

const SKUS = [
  { code: "ZBL100", name: "ZENVIO BODY LOTION 100 ML", caseSize: 48, rate: 84 },
  { code: "ZBL200", name: "ZENVIO BODY LOTION 200 ML", caseSize: 24, rate: 160 },
  { code: "ZBL400", name: "ZENVIO BODY LOTION 400 ML", caseSize: 12, rate: 289 },
  { code: "ZBLC", name: "ZENVIO BODY LOTION COMBO 100ML+200ML", caseSize: 12, rate: 226 },
  { code: "ZFW50", name: "ZENVIO FACE WASH 50 G TRIAL", caseSize: 72, rate: 42 },
  { code: "ZFW100", name: "ZENVIO FACE WASH 100 G", caseSize: 48, rate: 108 },
  { code: "ZFW150", name: "ZENVIO FACE WASH 150 G", caseSize: 36, rate: 152 },
  { code: "ZSH180", name: "ZENVIO SHAMPOO 180 ML", caseSize: 36, rate: 118 },
  { code: "ZSH340", name: "ZENVIO SHAMPOO 340 ML", caseSize: 24, rate: 208 },
  { code: "ZSHS5", name: "ZENVIO SHAMPOO SACHET 5 ML STRIP OF 16", caseSize: 50, rate: 14 },
  { code: "ZDW500", name: "ZENVIO DISHWASH GEL 500 ML", caseSize: 24, rate: 92 },
  { code: "ZDW1L", name: "ZENVIO DISHWASH GEL 1 L", caseSize: 12, rate: 172 },
  { code: "ZDB200", name: "ZENVIO DISHWASH BAR 200 G", caseSize: 100, rate: 17 },
  { code: "ZDT1K", name: "ZENVIO DETERGENT POWDER 1 KG", caseSize: 24, rate: 84 },
  { code: "ZTP100", name: "ZENVIO TOOTHPASTE 100 G", caseSize: 72, rate: 46 },
  { code: "ZTP200", name: "ZENVIO TOOTHPASTE 200 G", caseSize: 36, rate: 89 },
] as const;
type Sku = (typeof SKUS)[number];
const sku = (code: string) => SKUS.find((s) => s.code === code)!;

const GT = [
  "Sri Sai Kirana Stores", "Lakshmi General Stores", "New Bharat Provisions", "Mahaveer Kirana", "Basaveshwar Stores",
  "Annapurna Provision Stores", "Shree Durga General Store", "Siddharoodha Kirana", "Hanuman Stores", "Gokul Provisions",
  "Navanagar Kirana", "Kalyan General Stores", "Ganesh Provision Centre", "Vidya Nagar Stores", "Chamundi Kirana",
  "Raghavendra Stores", "Sangam Provisions", "Gajanan Kirana", "Patil General Stores", "Sri Krishna Stores",
  "Ambika Provisions", "Maruti Kirana", "Keshav Stores", "Unkal Provision Stores", "Deshpande Nagar Kirana",
  "Tirumala Stores", "Om Sai Provisions", "Kanaka Stores",
];
const MT = ["Hubli Fresh Mart", "Twin City Supermarket", "DailyNeeds Hypermart", "Value Plus Supermarket", "Green Basket Mart"];
const WS = ["Shree Renuka Traders", "Kittur Wholesale Agencies", "Basava Trading Co."];
const RETAILERS = [
  ...GT.map((name) => ({ name, channel: "General Trade" })),
  ...MT.map((name) => ({ name, channel: "Modern Trade" })),
  ...WS.map((name) => ({ name, channel: "Wholesale" })),
].map((r, i) => ({ ...r, code: `R${String(i + 1).padStart(3, "0")}` }));
type Retailer = (typeof RETAILERS)[number];
const retailer = (code: string) => RETAILERS.find((r) => r.code === code)!;

/* ---------- invoices ---------- */

interface InvLine { sku: Sku; units: number; rate: number }
interface Invoice { date: string; retailer: Retailer; lines: InvLine[]; tag?: string; no?: string }

function* days(from: string, to: string) {
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400000)
    yield new Date(t).toISOString().slice(0, 10);
}
const isSunday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;

function randomInvoice(date: string): Invoice {
  const roll = rand();
  const r = roll < 0.8 ? retailer(`R${String(int(1, 28)).padStart(3, "0")}`) : roll < 0.92 ? retailer(`R0${int(29, 33)}`) : retailer(`R0${int(34, 36)}`);
  const lines: InvLine[] = [];
  const used = new Set<string>();
  const add = (s: Sku, units: number) => {
    if (used.has(s.code) || units === 0) return;
    used.add(s.code);
    lines.push({ sku: s, units, rate: chance(0.1) ? round2(s.rate * 0.97) : s.rate });
  };
  if (chance(0.55)) {
    const cases = int(1, 13);
    if (chance(0.45)) {
      const a = int(0, cases);
      add(sku("ZBL100"), a * 48);
      add(sku("ZBL200"), (cases - a) * 24 + (chance(0.2) ? int(1, 23) : 0));
    } else {
      const s = chance(0.5) ? sku("ZBL100") : sku("ZBL200");
      add(s, cases * s.caseSize + (chance(0.15) ? int(1, s.caseSize - 1) : 0));
    }
    if (chance(0.15)) add(sku("ZBLC"), int(1, 3) * 12);
  }
  const others = SKUS.filter((s) => !s.code.startsWith("ZBL1") && !s.code.startsWith("ZBL2") && s.code !== "ZBLC");
  const extra = int(lines.length ? 0 : 1, 3);
  for (let i = 0; i < extra; i++) {
    const s = pickOne(others);
    add(s, chance(0.6) ? int(1, 4) * s.caseSize : int(6, s.caseSize * 2));
  }
  return { date, retailer: r, lines };
}

// Invoices planted so every kind of mistake in the filed claim sheet exists. Units are exact cases.
const PLANTED: { tag: string; date: string; retailer: string; lines: [string, number][] }[] = [
  { tag: "worked_example", date: "2026-11-07", retailer: "R001", lines: [["ZBL200", 144]] }, // 6 cases, Rs 460.80 as in the circular
  { tag: "before_start", date: "2026-10-31", retailer: "R002", lines: [["ZBL200", 144]] },
  { tag: "after_end", date: "2026-12-01", retailer: "R005", lines: [["ZBL100", 192], ["ZBL200", 72]] },
  { tag: "mt_outlet", date: "2026-11-12", retailer: "R030", lines: [["ZBL200", 192]] },
  { tag: "combo_included", date: "2026-11-18", retailer: "R007", lines: [["ZBL200", 144], ["ZBLC", 24]] },
  { tag: "combo_included", date: "2026-11-24", retailer: "R011", lines: [["ZBL100", 240], ["ZBLC", 36]] },
  { tag: "wrong_slab", date: "2026-11-05", retailer: "R003", lines: [["ZBL200", 264]] },
  { tag: "wrong_slab", date: "2026-11-14", retailer: "R009", lines: [["ZBL100", 288], ["ZBL200", 96]] },
  { tag: "wrong_slab", date: "2026-11-21", retailer: "R015", lines: [["ZBL200", 312]] },
  { tag: "arith_error", date: "2026-11-09", retailer: "R019", lines: [["ZBL200", 144]] },
  { tag: "typo_invoice", date: "2026-11-16", retailer: "R021", lines: [["ZBL200", 168]] },
  { tag: "duplicate", date: "2026-11-26", retailer: "R024", lines: [["ZBL100", 288]] },
  { tag: "missed", date: "2026-11-03", retailer: "R004", lines: [["ZBL200", 120]] },
  { tag: "missed", date: "2026-11-11", retailer: "R012", lines: [["ZBL100", 480]] },
  { tag: "missed", date: "2026-11-19", retailer: "R017", lines: [["ZBL200", 216]] },
  { tag: "missed", date: "2026-11-27", retailer: "R026", lines: [["ZBL100", 144], ["ZBL200", 96]] },
];

const invoices: Invoice[] = [];
for (const d of days("2026-10-28", "2026-12-03")) {
  if (isSunday(d)) continue;
  const n = d.startsWith("2026-11") ? int(4, 6) : 2;
  const today = Array.from({ length: n }, () => randomInvoice(d));
  for (const p of PLANTED.filter((x) => x.date === d))
    today.splice(int(0, today.length), 0, {
      date: d,
      retailer: retailer(p.retailer),
      tag: p.tag,
      lines: p.lines.map(([code, units]) => ({ sku: sku(code), units, rate: sku(code).rate })),
    });
  invoices.push(...today);
}
const seq = new Map<string, number>();
for (const inv of invoices) {
  const ym = inv.date.slice(2, 4) + inv.date.slice(5, 7);
  const n = (seq.get(ym) ?? 0) + 1;
  seq.set(ym, n);
  inv.no = `VTL/${ym}/${String(n).padStart(4, "0")}`;
}
const returns: Invoice[] = [
  { date: "2026-11-20", retailer: retailer("R006"), no: "SR/2611/0001", lines: [{ sku: sku("ZBL200"), units: -24, rate: 160 }] },
  { date: "2026-11-28", retailer: retailer("R013"), no: "SR/2611/0002", lines: [{ sku: sku("ZDW500"), units: -12, rate: 92 }] },
];

/* ---------- sales register (deliberately messy, like a real export) ---------- */

const serial = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86400000 + 25569;
const indian = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;

const header = ["Inv No.", "Inv Date", "Party Name", "Party Code", "Outlet Type", "Item Code", "Item Description", "Billed Qty (Pcs)", "Rate", "Taxable Amt", "GST %", "GST Amt", "Total Amt"];
const aoa: unknown[][] = [
  ["VARDHAN TRADE LINKS, HUBBALLI"],
  ["Sales Register - Item wise   |   28-10-2026 to 03-12-2026"],
  [],
  header,
];
const truthLines: SalesLine[] = [];
const all = [...invoices, ...returns].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
let gross = 0;
all.forEach((inv, idx) => {
  if (idx === Math.floor(all.length / 2)) aoa.push([]); // a stray blank row, as exports often have
  for (const l of inv.lines) {
    const taxable = round2(l.units * l.rate);
    const gst = round2(taxable * 0.18);
    gross += taxable;
    const dateCell = chance(0.1) ? dmy(inv.date) : { t: "n", v: serial(inv.date), z: "dd-mmm-yy" };
    const taxCell = chance(0.08) ? indian(taxable) : taxable;
    aoa.push([inv.no, dateCell, inv.retailer.name, inv.retailer.code, inv.retailer.channel, l.sku.code, l.sku.name, l.units, l.rate, taxCell, 18, gst, round2(taxable + gst)]);
    truthLines.push({
      row: aoa.length,
      invoiceNo: inv.no!,
      date: inv.date,
      retailer: inv.retailer.name,
      retailerCode: inv.retailer.code,
      channel: inv.retailer.channel,
      productCode: l.sku.code,
      productName: l.sku.name,
      units: l.units,
      taxableValue: taxable,
      caseSize: null,
    });
  }
});
aoa.push(["Grand Total", "", "", "", "", "", "", "", "", round2(gross), "", "", ""]);

function sheetFrom(rows: unknown[][]): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  let maxC = 0;
  rows.forEach((row, r) =>
    row.forEach((v, c) => {
      maxC = Math.max(maxC, c);
      if (v === "" || v === null || v === undefined) return;
      const ref = XLSX.utils.encode_cell({ r, c });
      if (typeof v === "object") ws[ref] = v as XLSX.CellObject;
      else if (typeof v === "number") ws[ref] = { t: "n", v };
      else ws[ref] = { t: "s", v: String(v) };
    }),
  );
  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: maxC } });
  ws["!cols"] = rows[3]?.map((_, i) => ({ wch: [16, 11, 28, 10, 14, 10, 40, 14, 9, 13, 7, 11, 12][i] ?? 12 }));
  return ws;
}
function writeXlsx(file: string, sheetName: string, rows: unknown[][]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheetFrom(rows), sheetName);
  fs.writeFileSync(path.join(OUT, file), XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
}
writeXlsx("sales-register-nov-2026.xlsx", "Sales Register", aoa);

/* ---------- answer-key rules ---------- */

const products = listProducts(truthLines);
function decisions(included: string[], caseSizes: Record<string, number> = {}): ProductDecision[] {
  return products.map((p) => ({
    key: p.key,
    name: p.name,
    code: p.code,
    included: included.includes(p.code ?? ""),
    why: included.includes(p.code ?? "") ? "In the scheme (answer key)" : "Not in the scheme (answer key)",
    caseSize: p.code ? (caseSizes[p.code] ?? null) : null,
  }));
}
const slab = (min: number, max: number | null, benefitType: Slab["benefitType"], benefitValue: number, perEvery: number | null = null): Slab => ({
  min, max, benefitType, benefitValue, perEvery, quote: "",
});
function rule(r: Omit<ApprovedRule, "schemeCode" | "brand" | "title" | "products"> & { included: string[]; caseSizes?: Record<string, number> }): ApprovedRule {
  const { included, caseSizes, ...rest } = r;
  return { schemeCode: null, brand: "Zenvio", title: "", products: decisions(included, caseSizes), ...rest };
}

const S1 = rule({
  validFrom: "2026-11-01", validTo: "2026-11-30", channels: ["GT"], basis: "invoice", measure: "cases",
  slabs: [slab(5, 9, "percent", 2), slab(10, null, "percent", 3)], capPerRetailer: null, claimDeadline: "2026-12-31",
  included: ["ZBL100", "ZBL200"], caseSizes: { ZBL100: 48, ZBL200: 24 },
});
const S2 = rule({
  validFrom: "2026-11-10", validTo: "2026-11-25", channels: [], basis: "invoice_line", measure: "units",
  slabs: [slab(0, null, "per_unit", 4)], capPerRetailer: null, claimDeadline: "2026-12-15", included: ["ZFW100", "ZFW150"],
});
const S3 = rule({
  validFrom: "2026-11-01", validTo: "2026-11-30", channels: [], basis: "invoice_line", measure: "units",
  slabs: [slab(0, null, "free_units", 1, 12)], capPerRetailer: null, claimDeadline: "2026-12-20", included: ["ZSH180"],
});
const S4 = rule({
  validFrom: "2026-11-01", validTo: "2026-11-30", channels: ["GT"], basis: "retailer_period", measure: "value",
  slabs: [slab(10000, 19999, "percent", 1.5), slab(20000, null, "percent", 2.5)], capPerRetailer: 1000, claimDeadline: "2026-12-31",
  included: ["ZDW500", "ZDW1L"],
});
const S5 = rule({
  validFrom: "2026-11-01", validTo: "2026-11-15", channels: ["GT"], basis: "invoice", measure: "cases",
  slabs: [slab(3, null, "percent", 5)], capPerRetailer: null, claimDeadline: "2026-12-10",
  included: ["ZTP100", "ZTP200"], caseSizes: { ZTP100: 72, ZTP200: 36 },
});

const totals = Object.fromEntries(
  Object.entries({ S1, S2, S3, S4, S5 }).map(([k, r]) => {
    const res = checkClaims(r, truthLines);
    if (res.blockers.length) throw new Error(`${k}: ${res.blockers.join("; ")}`);
    return [k, res];
  }),
);

/* ---------- the claim sheet a clerk filed for Winter Care, with planted mistakes ---------- */

const s1Groups = new Map(totals.S1.groups.map((g) => [g.invoiceNos[0], g]));
const blValue = (inv: Invoice, withCombo = false) =>
  inv.lines.filter((l) => ["ZBL100", "ZBL200"].includes(l.sku.code) || (withCombo && l.sku.code === "ZBLC")).reduce((a, l) => a + round2(l.units * l.rate), 0);
const blCases = (inv: Invoice, withCombo = false) =>
  inv.lines.filter((l) => ["ZBL100", "ZBL200"].includes(l.sku.code) || (withCombo && l.sku.code === "ZBLC")).reduce((a, l) => a + l.units / l.sku.caseSize, 0);
const clerkPct = (cases: number) => (cases >= 10 ? 3 : cases >= 5 ? 2 : 0);

interface Claim { invoiceNo: string; date: string; retailer: string; cases: number; value: number; pct: number; amount: number }
const claims: Claim[] = [];
const expectedVerdicts: Record<string, string[]> = {};
const expect = (no: string, v: string) => (expectedVerdicts[no] ??= []).push(v);

for (const inv of invoices) {
  const g = s1Groups.get(inv.no!);
  const base = { date: inv.date, retailer: inv.retailer.name };
  switch (inv.tag) {
    case "missed":
      expect(inv.no!, "missed");
      continue;
    case "before_start":
    case "after_end":
    case "mt_outlet": {
      const c = blCases(inv);
      claims.push({ ...base, invoiceNo: inv.no!, cases: c, value: blValue(inv), pct: clerkPct(c), amount: round2((blValue(inv) * clerkPct(c)) / 100) });
      expect(inv.no!, "not_eligible");
      continue;
    }
    case "combo_included": {
      const c = blCases(inv, true);
      const v = blValue(inv, true);
      claims.push({ ...base, invoiceNo: inv.no!, cases: c, value: v, pct: clerkPct(c), amount: round2((v * clerkPct(c)) / 100) });
      expect(inv.no!, "over");
      continue;
    }
    case "wrong_slab":
      claims.push({ ...base, invoiceNo: inv.no!, cases: blCases(inv), value: blValue(inv), pct: 2, amount: round2(blValue(inv) * 0.02) });
      expect(inv.no!, "under");
      continue;
    case "arith_error":
      claims.push({ ...base, invoiceNo: inv.no!, cases: blCases(inv), value: blValue(inv), pct: 2, amount: 640.8 });
      expect(inv.no!, "over");
      continue;
    case "typo_invoice": {
      const typo = inv.no!.replace(/\/0(\d{3})$/, "/$1");
      claims.push({ ...base, invoiceNo: typo, cases: blCases(inv), value: blValue(inv), pct: 2, amount: g!.benefitPaise / 100 });
      expect(typo, "not_in_register");
      expect(inv.no!, "missed");
      continue;
    }
    case "duplicate": {
      const row = { ...base, invoiceNo: inv.no!, cases: blCases(inv), value: blValue(inv), pct: 2, amount: g!.benefitPaise / 100 };
      claims.push(row, { ...row });
      expect(inv.no!, "ok");
      expect(inv.no!, "duplicate");
      continue;
    }
    default:
      if (g && g.benefitPaise > 0) {
        const c = blCases(inv);
        claims.push({ ...base, invoiceNo: inv.no!, cases: c, value: blValue(inv), pct: clerkPct(c), amount: g.benefitPaise / 100 });
        expect(inv.no!, "ok");
      }
  }
}
claims.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
const claimRows: unknown[][] = [
  ["VARDHAN TRADE LINKS - SCHEME CLAIM"],
  ["Scheme: ZHC/NOV26/014 Winter Care Bonanza (Body Lotion)   |   Period: November 2026"],
  [],
  ["Sr No", "Invoice No", "Inv Date", "Retailer Name", "Cases", "Taxable Value (Rs)", "Claim @ %", "Claim Amount (Rs)"],
  ...claims.map((c, i) => [i + 1, c.invoiceNo, dmy(c.date), c.retailer, round2(c.cases), round2(c.value), c.pct, c.amount]),
  ["", "", "", "TOTAL", "", "", "", round2(claims.reduce((a, c) => a + c.amount, 0))],
];
writeXlsx("claim-filed-winter-care.xlsx", "Claim", claimRows);

/* ---------- circulars: PDF, text and a WhatsApp screenshot ---------- */

const LETTER_CSS = `
@page { size: A4; margin: 18mm 18mm 20mm; }
body { font-family: "Helvetica Neue", Arial, sans-serif; font-size: 10.5pt; color: #1b1b1b; line-height: 1.45; }
.head { border-bottom: 2px solid #0f5132; padding-bottom: 8px; margin-bottom: 16px; }
.brand { font-size: 16pt; font-weight: 700; color: #0f5132; letter-spacing: .4px; }
.addr { font-size: 8pt; color: #555; margin-top: 2px; }
.meta { display: flex; justify-content: space-between; margin-bottom: 10px; }
.sub { font-weight: 700; text-decoration: underline; }
table { border-collapse: collapse; margin: 10px 0 12px; width: 100%; }
.grid th, .grid td { border: 1px solid #8a8a8a; padding: 6px 8px; text-align: left; }
.grid th { background: #eef3f0; }
.kv td { padding: 4px 10px 4px 0; vertical-align: top; }
.kv td:first-child { font-weight: 600; width: 30%; }
.sign { margin-top: 28px; }`;

const letter = (body: string) => `<!doctype html><html><head><meta charset="utf-8"><style>${LETTER_CSS}</style></head><body>
<div class="head"><div class="brand">ZENVIO HOME &amp; PERSONAL CARE PVT. LTD.</div>
<div class="addr">Plot 14, Industrial Area, Dharwad, Karnataka 580011 &middot; Fictional company for a product demo</div></div>
${body}</body></html>`;

function chrome(args: string[]) {
  execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", ...args], { stdio: "ignore" });
}
function toPdf(htmlFile: string, pdfName: string) {
  const html = path.join(BUILD, pdfName.replace(/\.pdf$/, ".html"));
  fs.writeFileSync(html, letter(fs.readFileSync(path.join(SRC, htmlFile), "utf8")));
  const pdf = path.join(OUT, pdfName);
  chrome(["--no-pdf-header-footer", "--print-to-pdf-no-header", `--print-to-pdf=${pdf}`, `file://${html}`]);
  // Chrome stamps the print time into CreationDate and ModDate. Pin both so reruns give identical bytes.
  // The replacement has the same length, so the PDF's byte offsets stay valid.
  const bytes = fs.readFileSync(pdf, "latin1").replace(/\(D:\d{14}([+-]\d\d'\d\d'|Z)\)/g, (m) => `(D:20261101000000${m.slice(17)}`);
  fs.writeFileSync(pdf, bytes, "latin1");
}
function whatsappPng(txtFile: string, pngName: string) {
  const text = fs.readFileSync(path.join(SRC, txtFile), "utf8").trim();
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\*(.+?)\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
  const html = path.join(BUILD, pngName.replace(/\.png$/, ".html"));
  fs.writeFileSync(
    html,
    `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#e5ddd5;font-family:-apple-system,"Helvetica Neue",Arial,sans-serif}
.bar{background:#075e54;color:#fff;padding:14px 16px;font-size:15px;font-weight:600}
.bar small{display:block;font-weight:400;opacity:.8;font-size:12px}
.wrap{padding:14px 12px}
.msg{background:#fff;border-radius:8px;padding:9px 11px 18px;font-size:14.5px;line-height:1.42;max-width:340px;position:relative;box-shadow:0 1px .5px rgba(0,0,0,.13)}
.name{color:#1f7aec;font-size:12.5px;font-weight:600;margin-bottom:3px}
.time{position:absolute;right:9px;bottom:4px;font-size:11px;color:#999}
</style></head><body><div class="bar">Zenvio Distributors Hubli<small>Ramesh ASM, you and 41 others</small></div>
<div class="wrap"><div class="msg"><div class="name">Ramesh ASM</div>${esc}<span class="time">10:42 am</span></div></div></body></html>`,
  );
  chrome(["--window-size=400,560", `--screenshot=${path.join(OUT, pngName)}`, `file://${html}`]);
}

toPdf("s1-winter-care-body-lotion.html", "s1-winter-care-body-lotion.pdf");
toPdf("s2-face-wash-offer.html", "s2-face-wash-offer.pdf");
toPdf("s4-dishwash-retailer-target.html", "s4-dishwash-retailer-target.pdf");
toPdf("s7-price-revision.html", "s7-price-revision.pdf");
toPdf("s9-body-lotion-400-conflict.html", "s9-body-lotion-400-conflict.pdf");
whatsappPng("s5-toothpaste-whatsapp.txt", "s5-toothpaste-whatsapp.png");
for (const f of ["s3-shampoo-buy12-get1.txt", "s5-toothpaste-whatsapp.txt", "s6-detergent-unclear.txt", "s8-shelf-visibility.txt", "s10-bundle-offer.txt"])
  fs.copyFileSync(path.join(SRC, f), path.join(OUT, f));

/* ---------- answer key and sample list ---------- */

const keyOf = (r: ApprovedRule) => ({
  validFrom: r.validFrom,
  validTo: r.validTo,
  channels: r.channels,
  basis: r.basis,
  measure: r.measure,
  slabs: r.slabs.map((s) => ({ min: s.min, max: s.max, benefitType: s.benefitType, benefitValue: s.benefitValue, perEvery: s.perEvery })),
  capPerRetailer: r.capPerRetailer,
  includedCodes: r.products.filter((p) => p.included).map((p) => p.code),
  caseSizes: Object.fromEntries(r.products.filter((p) => p.included && p.caseSize).map((p) => [p.code, p.caseSize])),
});

const circulars = [
  { id: "s1", file: "s1-winter-care-body-lotion.pdf", label: "Winter Care: Body Lotion slabs (PDF)", kind: "scheme", rule: S1, total: totals.S1.totalPaise },
  { id: "s2", file: "s2-face-wash-offer.pdf", label: "Face Wash Rs 4 off (PDF)", kind: "scheme", rule: S2, total: totals.S2.totalPaise },
  { id: "s3", file: "s3-shampoo-buy12-get1.txt", label: "Shampoo buy 12 get 1 (email text)", kind: "scheme", rule: S3, total: totals.S3.totalPaise },
  { id: "s4", file: "s4-dishwash-retailer-target.pdf", label: "Dishwash retailer target (PDF)", kind: "scheme", rule: S4, total: totals.S4.totalPaise },
  { id: "s5", file: "s5-toothpaste-whatsapp.txt", label: "Toothpaste, Hinglish WhatsApp (text)", kind: "scheme", rule: S5, total: totals.S5.totalPaise },
  { id: "s5img", file: "s5-toothpaste-whatsapp.png", label: "Toothpaste, WhatsApp screenshot (image)", kind: "scheme", rule: S5, total: totals.S5.totalPaise },
  { id: "s6", file: "s6-detergent-unclear.txt", label: "Detergent: dates and case size missing", kind: "unclear" },
  { id: "s7", file: "s7-price-revision.pdf", label: "Price revision letter (not a scheme)", kind: "not_scheme" },
  { id: "s8", file: "s8-shelf-visibility.txt", label: "Shelf display payment (cannot calculate)", kind: "unsupported" },
  { id: "s9", file: "s9-body-lotion-400-conflict.pdf", label: "Body Lotion 400ml: conflicting end dates (PDF)", kind: "unclear" },
  { id: "s10", file: "s10-bundle-offer.txt", label: "Bundle across two products (cannot calculate)", kind: "unsupported" },
];

fs.writeFileSync(
  path.join(ROOT, "fixtures", "answers.json"),
  JSON.stringify(
    {
      note: "Generated by scripts/make-fixtures.ts. All companies, people and numbers are fictional.",
      register: { file: "sales-register-nov-2026.xlsx", lines: truthLines.length, taxableTotal: round2(gross) },
      circulars: circulars.map(({ rule: r, total, ...c }) => ({ ...c, ...(r ? { expect: keyOf(r), expectedTotalPaise: total } : {}) })),
      claims: { file: "claim-filed-winter-care.xlsx", circular: "s1", rows: claims.length, expectedVerdicts },
    },
    null,
    2,
  ) + "\n",
);
fs.writeFileSync(
  path.join(OUT, "index.json"),
  JSON.stringify(
    {
      circulars: circulars.map(({ id, file, label }) => ({ id, file, label })),
      register: "sales-register-nov-2026.xlsx",
      claims: "claim-filed-winter-care.xlsx",
    },
    null,
    2,
  ) + "\n",
);

const rupees = (p: number) => `Rs ${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
console.log(`register: ${truthLines.length} lines, ${invoices.length + returns.length} invoices`);
for (const [k, r] of Object.entries(totals)) console.log(`${k}: ${r.groups.filter((g) => g.benefitPaise > 0).length} earning groups, ${rupees(r.totalPaise)}`);
console.log(`claim sheet: ${claims.length} rows, claimed ${rupees(Math.round(claims.reduce((a, c) => a + c.amount, 0) * 100))}`);
