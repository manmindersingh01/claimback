/*
 * Small, pure helpers for the messy parts of Indian business data:
 * lakh-style numbers, many date formats, product names with pack sizes, channel names,
 * and checking that a quote really appears in a document.
 */

/* ---------- numbers and money ---------- */

export function parseNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  let s = v.trim();
  if (!s || s === "-" || s === "--") return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s
    .replace(/₹|\binr\b|\brs\.?/gi, "")
    .replace(/\s*\b(dr|cr)\.?$/i, "")
    .replace(/[,\s]/g, "");
  if (s.endsWith("-")) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = parseFloat(s);
  return negative ? -n : n;
}

export const toPaise = (rupees: number) => Math.round(rupees * 100);

export function formatRupees(rupees: number): string {
  const sign = rupees < 0 ? "-" : "";
  return `${sign}₹${Math.abs(rupees).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const formatPaise = (paise: number) => formatRupees(paise / 100);

export function formatQty(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString("en-IN") : n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

/* ---------- dates ---------- */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
};

function isoDate(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCMonth() !== m - 1) return null; // e.g. 31 November
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const fullYear = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));

export function excelSerialToISO(serial: number): string | null {
  const ms = Math.round((serial - 25569) * 86400000);
  const d = new Date(ms);
  return isoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Parses the date formats found in Indian registers. Numeric dates default to day-month-year. */
export function parseDate(v: unknown, order: "DMY" | "MDY" = "DMY"): string | null {
  if (typeof v === "number") return v > 20000 && v < 80000 ? excelSerialToISO(v) : null;
  if (v instanceof Date) return isoDate(v.getFullYear(), v.getMonth() + 1, v.getDate());
  if (typeof v !== "string") return null;
  const s = v
    .trim()
    .toLowerCase()
    .replace(/(\d)(st|nd|rd|th)\b/g, "$1")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ");
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return isoDate(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\s\-/.]+([a-z]{3,9})\.?[\s\-/.]+(\d{2}|\d{4})$/);
  if (m && MONTHS[m[2]]) return isoDate(fullYear(m[3]), MONTHS[m[2]], +m[1]);
  m = s.match(/^([a-z]{3,9})\.?[\s\-/.]+(\d{1,2})[\s\-/.]+(\d{2}|\d{4})$/);
  if (m && MONTHS[m[1]]) return isoDate(fullYear(m[3]), MONTHS[m[1]], +m[2]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    const y = fullYear(m[3]);
    return order === "MDY" ? isoDate(y, a, b) : isoDate(y, b, a);
  }
  return null;
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d} ${names[m - 1]} ${y}`;
}

/* ---------- product names ---------- */

const STOPWORDS = new Set([
  "pack", "packs", "sku", "skus", "variant", "variants", "all", "of", "the", "and", "range", "only", "size",
  "sizes", "pcs", "pc", "piece", "pieces", "unit", "units", "with", "in", "for", "each", "every", "new", "x",
]);

/** Writes pack sizes one way: "100 ML" -> "100ml", "1 Ltr" -> "1l", "200 gms" -> "200g". */
export function normalizeUnits(s: string): string {
  return s
    .toLowerCase()
    .replace(/(\d+(?:\.\d+)?)\s*(millilitres?|milliliters?|ml)\b/g, "$1ml")
    .replace(/(\d+(?:\.\d+)?)\s*(litres?|liters?|ltrs?|lt|l)\b/g, "$1l")
    .replace(/(\d+(?:\.\d+)?)\s*(kilograms?|kgs?|kilo)\b/g, "$1kg")
    .replace(/(\d+(?:\.\d+)?)\s*(grams?|gms?|gm|g)\b/g, "$1g");
}

export function nameTokens(s: string): string[] {
  return normalizeUnits(s)
    .replace(/[^a-z0-9.]+/g, " ")
    .split(" ")
    .map((t) => t.replace(/^\.+|\.+$/g, ""))
    .filter((t) => t && !STOPWORDS.has(t));
}

/** True when every word of the circular's fragment appears in the register's product name. */
export function nameMatches(fragment: string, productName: string): boolean {
  const wanted = nameTokens(fragment);
  if (wanted.length === 0) return false;
  const have = new Set(nameTokens(productName));
  return wanted.every((t) => have.has(t));
}

export const compactKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

export function productKey(code: string | null, name: string): string {
  const c = code?.trim();
  return c ? `code:${c.toUpperCase()}` : `name:${compactKey(normalizeUnits(name))}`;
}

/* ---------- invoices, retailers, channels ---------- */

export const invoiceKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "");
export const retailerKey = (s: string) => compactKey(s);

export function canonicalChannel(s: string): string {
  // Circulars write "GT outlets only" or "kirana stores"; the trailing words say nothing about the channel.
  const t = s
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/(outlets?|stores?|shops?|channel|only)+$/, "");
  if (["gt", "generaltrade", "traditionaltrade", "tt", "kirana", "grocery", "groceryretail"].includes(t)) return "GT";
  if (["mt", "moderntrade", "supermarket", "supermarkets", "hypermarket", "chain"].includes(t)) return "MT";
  if (["ws", "wholesale", "wholesaler", "wholesalers"].includes(t)) return "WHOLESALE";
  if (["chemist", "chemists", "pharmacy", "medical", "medicalstore"].includes(t)) return "CHEMIST";
  return s.trim().toUpperCase();
}

/* ---------- quotes ---------- */

function compactText(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Checks that a quote the model gave really appears in the source document.
 * Spacing and punctuation are ignored; every letter and digit must match, in order.
 * A quote shortened with "...", or copied as several lines, is checked part by part, in order (for example a
 * table's column heading on one line and the row on another).
 */
export function quoteFound(quoteText: string, source: string): boolean {
  const parts = quoteText
    .split(/\.\.\.|…|\n/)
    .map((p) => compactText(p))
    .filter(Boolean);
  if (parts.length === 0) return false;
  const src = compactText(source);
  let from = 0;
  for (const p of parts) {
    const at = src.indexOf(p, from);
    if (at < 0) return false;
    from = at + p.length;
  }
  return true;
}
