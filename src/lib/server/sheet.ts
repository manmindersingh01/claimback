import * as XLSX from "xlsx";
import { z } from "zod";
import { LlmError, MODELS, structured, type Usage } from "./llm";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "../limits";
import { parseDate, parseNumber } from "../normalize";
import type { ClaimRow, SalesLine } from "../types";

/*
 * Reading a spreadsheet. The model only looks at the first rows and says which column is which;
 * code then reads every row itself, so a misread can never change a number. Rows that cannot be
 * read are skipped with a reason the user can see.
 */

const col = (what: string) => z.string().nullable().describe(`Column letter holding ${what}, or null if there is no such column.`);

const SalesMappingSchema = z.object({
  isSalesRegister: z.boolean().describe("false if this is not an item-wise sales register (for example a bank statement, a price list or a claim sheet)."),
  headerRow: z.number().describe("Row number of the column headings."),
  invoiceNo: col("the invoice or bill number"),
  date: col("the invoice date"),
  retailer: col("the customer, retailer or party name"),
  retailerCode: col("a customer or party code"),
  channel: col("the outlet type or channel, such as GT, MT or wholesale"),
  productCode: col("the product or item code"),
  productName: col("the product or item name"),
  quantity: col("the quantity sold"),
  quantityUnit: z.enum(["units", "cases"]).describe("Whether the quantity column counts units (pieces) or cases."),
  caseSize: col("units per case"),
  taxableValue: col("the value before GST (taxable value, assessable value, or amount before tax)"),
  rate: col("the rate per unit before GST"),
  dateOrder: z.enum(["DMY", "MDY"]).describe("How all-numeric dates such as 05/11/2026 are written in this sheet."),
});

const ClaimsMappingSchema = z.object({
  isClaimSheet: z.boolean().describe("false if this is not a list of scheme claims (amounts claimed per invoice or per retailer)."),
  headerRow: z.number().describe("Row number of the column headings."),
  invoiceNo: col("the invoice or bill number"),
  retailer: col("the retailer or party name"),
  product: col("the product, if claims are listed per product"),
  amount: col("the amount claimed in rupees"),
});

export type SalesMapping = z.infer<typeof SalesMappingSchema>;
type ClaimsMapping = z.infer<typeof ClaimsMappingSchema>;

export interface Skipped {
  row: number;
  reason: string;
}

interface Base {
  fileName: string;
  sheetName: string;
  columns: { field: string; column: string; heading: string }[];
  skipped: Skipped[];
  dataRows: number;
  usage: Usage[];
}
export interface SalesSheet extends Base {
  kind: "sales";
  lines: SalesLine[];
}
export interface ClaimsSheet extends Base {
  kind: "claims";
  claims: ClaimRow[];
}

const MAP_SYSTEM = `You look at the first rows of a spreadsheet exported by an Indian distributor and say which column holds which field. Answer with column letters as shown (A, B, C...). Use null when no column holds a field; never pick a column that only roughly fits. Headings can be in any wording, for example "Voucher No" or "Bill No" for the invoice number, "Particulars" or "Stock Item" for the product, "Assessable Value" or "Taxable Amt" for the value before GST.`;

export function readWorkbook(
  bytes: Uint8Array,
  name: string,
  what: "register" | "claim sheet" = "register",
): { sheetName: string; raw: unknown[][]; shown: string[][] } {
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new LlmError(`That file is larger than ${MAX_UPLOAD_MB} MB. Upload a smaller export.`, 413);
  if (!/\.(xlsx|xls|xlsm|csv|ods)$/i.test(name)) throw new LlmError(`Upload the ${what} as Excel (.xlsx or .xls) or CSV.`, 415);
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(bytes, { type: "array", cellDates: false, raw: false });
  } catch {
    throw new LlmError("This spreadsheet could not be opened. It may be damaged or password-protected.", 422);
  }
  // Use the sheet with the most filled cells.
  let best = { sheetName: "", count: -1 };
  for (const s of wb.SheetNames) {
    const count = Object.keys(wb.Sheets[s]).filter((k) => !k.startsWith("!")).length;
    if (count > best.count) best = { sheetName: s, count };
  }
  const ws = wb.Sheets[best.sheetName];
  const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
  const shown = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, raw: false, defval: "", blankrows: true });
  // Checked here so an empty file never costs a model call.
  if (raw.every((row) => row.every(isBlank))) throw new LlmError("The spreadsheet is empty.", 422);
  return { sheetName: best.sheetName, raw, shown };
}

function preview(sheetName: string, shown: string[][]): string {
  const lines = [`Sheet "${sheetName}" with ${shown.length} rows. First rows:`];
  shown.slice(0, 25).forEach((row, r) => {
    const cells = row
      .map((v, c) => (String(v).trim() ? `${XLSX.utils.encode_col(c)}: ${String(v).trim().slice(0, 60)}` : ""))
      .filter(Boolean);
    if (cells.length) lines.push(`Row ${r + 1} | ${cells.join(" | ")}`);
  });
  return lines.join("\n");
}

const colIndex = (letter: string | null): number | null => {
  if (!letter || !/^[A-Za-z]{1,3}$/.test(letter.trim())) return null;
  return XLSX.utils.decode_col(letter.trim().toUpperCase());
};

const isBlank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";
const asText = (v: unknown) => (isBlank(v) ? null : String(v).trim());
const isTotalRow = (row: unknown[]) => row.some((v) => typeof v === "string" && /^\s*(grand\s+)?total\b/i.test(v));

function columnsTable(mapping: Record<string, unknown>, fields: string[], headerRow: number, shown: string[][]) {
  return fields.flatMap((field) => {
    const idx = colIndex(mapping[field] as string | null);
    if (idx === null) return [];
    return [{ field, column: XLSX.utils.encode_col(idx), heading: String(shown[headerRow - 1]?.[idx] ?? "").trim() }];
  });
}

export async function readSalesSheet(bytes: Uint8Array, fileName: string): Promise<SalesSheet> {
  const { sheetName, raw, shown } = readWorkbook(bytes, fileName);
  const { data: m, usage } = await structured({
    step: "map register columns",
    model: MODELS.mapper,
    system: MAP_SYSTEM,
    content: `${preview(sheetName, shown)}\n\nThis should be an item-wise sales register: one row per product line of an invoice.`,
    schema: SalesMappingSchema,
    effort: "off",
    format: "json",
  });
  if (!m.isSalesRegister) throw new LlmError("This does not look like an item-wise sales register. Upload the register exported from Tally or your billing software.", 422);
  const { lines, skipped, dataRows } = parseSalesRows(raw, shown, m);
  return {
    kind: "sales",
    fileName,
    sheetName,
    lines,
    skipped,
    dataRows,
    usage: [usage],
    columns: columnsTable(m, ["invoiceNo", "date", "retailer", "retailerCode", "channel", "productCode", "productName", "quantity", "caseSize", "taxableValue", "rate"], m.headerRow, shown),
  };
}

/** Reads every data row with a known column mapping. Pure code, no model. */
export function parseSalesRows(raw: unknown[][], shown: string[][], m: SalesMapping): { lines: SalesLine[]; skipped: Skipped[]; dataRows: number } {
  const c = {
    invoiceNo: colIndex(m.invoiceNo), date: colIndex(m.date), retailer: colIndex(m.retailer), retailerCode: colIndex(m.retailerCode),
    channel: colIndex(m.channel), productCode: colIndex(m.productCode), productName: colIndex(m.productName), quantity: colIndex(m.quantity),
    caseSize: colIndex(m.caseSize), taxableValue: colIndex(m.taxableValue), rate: colIndex(m.rate),
  };
  const missing = [
    c.invoiceNo === null && "invoice number",
    c.date === null && "invoice date",
    c.retailer === null && "retailer",
    c.productName === null && c.productCode === null && "product",
    c.quantity === null && "quantity",
    c.taxableValue === null && c.rate === null && "value before GST or rate",
  ].filter(Boolean);
  if (missing.length) throw new LlmError(`The register has no column for: ${missing.join(", ")}.`, 422);

  const lines: SalesLine[] = [];
  const skipped: Skipped[] = [];
  let dataRows = 0;
  const at = (row: unknown[], i: number | null) => (i === null ? null : row[i]);
  for (let r = m.headerRow; r < raw.length; r++) {
    const row = raw[r] ?? [];
    const rowNo = r + 1;
    if (row.every(isBlank)) continue;
    if (isTotalRow(row)) {
      skipped.push({ row: rowNo, reason: "Total row" });
      continue;
    }
    dataRows++;
    const invoiceNo = asText(at(row, c.invoiceNo));
    const date = parseDate(at(row, c.date), m.dateOrder);
    const productName = asText(at(row, c.productName)) ?? asText(at(row, c.productCode));
    let units = parseNumber(at(row, c.quantity));
    const caseSize = parseNumber(at(row, c.caseSize));
    const rate = parseNumber(at(row, c.rate));
    let taxable = parseNumber(at(row, c.taxableValue));
    const problem = !invoiceNo
      ? "No invoice number"
      : !date
        ? `Date "${shown[r]?.[c.date!] ?? ""}" not understood`
        : !productName
          ? "No product"
          : units === null
            ? "Quantity is not a number"
            : null;
    if (problem) {
      skipped.push({ row: rowNo, reason: problem });
      continue;
    }
    if (m.quantityUnit === "cases" && caseSize) units = units! * caseSize;
    if (taxable === null && rate !== null) taxable = Math.round(units! * rate * 100) / 100;
    if (taxable === null) {
      skipped.push({ row: rowNo, reason: "No value before GST" });
      continue;
    }
    lines.push({
      row: rowNo,
      invoiceNo: invoiceNo!,
      date: date!,
      retailer: asText(at(row, c.retailer)) ?? "(no name)",
      retailerCode: asText(at(row, c.retailerCode)),
      channel: asText(at(row, c.channel)),
      productCode: asText(at(row, c.productCode)),
      productName: productName!,
      units: units!,
      taxableValue: taxable,
      caseSize: caseSize && caseSize > 0 ? caseSize : null,
    });
  }
  if (lines.length === 0) throw new LlmError("No rows in this register could be read. Check that it is an item-wise sales register.", 422);
  if (lines.length < dataRows * 0.5)
    throw new LlmError(`Only ${lines.length} of ${dataRows} rows could be read, so the columns were probably misread. Check the file.`, 422);

  return { lines, skipped, dataRows };
}

export async function readClaimsSheet(bytes: Uint8Array, fileName: string): Promise<ClaimsSheet> {
  const { sheetName, raw, shown } = readWorkbook(bytes, fileName, "claim sheet");
  const { data: m, usage } = await structured({
    step: "map claim-sheet columns",
    model: MODELS.mapper,
    system: MAP_SYSTEM,
    content: `${preview(sheetName, shown)}\n\nThis should be a scheme claim sheet: amounts a distributor claimed, per invoice or per retailer.`,
    schema: ClaimsMappingSchema,
    effort: "off",
    format: "json",
  });
  if (!m.isClaimSheet) throw new LlmError("This does not look like a claim sheet. It should list the amount claimed per invoice or per retailer.", 422);
  const c = { invoiceNo: colIndex(m.invoiceNo), retailer: colIndex(m.retailer), product: colIndex(m.product), amount: colIndex(m.amount) };
  if (c.amount === null) throw new LlmError("The claim sheet has no column for the claimed amount.", 422);
  if (c.invoiceNo === null && c.retailer === null) throw new LlmError("The claim sheet needs an invoice number or retailer column.", 422);

  const claims: ClaimRow[] = [];
  const skipped: Skipped[] = [];
  let dataRows = 0;
  for (let r = m.headerRow; r < raw.length; r++) {
    const row = raw[r] ?? [];
    if (row.every(isBlank)) continue;
    if (isTotalRow(row)) {
      skipped.push({ row: r + 1, reason: "Total row" });
      continue;
    }
    dataRows++;
    const amount = parseNumber(c.amount === null ? null : row[c.amount]);
    const invoiceNo = c.invoiceNo === null ? null : asText(row[c.invoiceNo]);
    const retailer = c.retailer === null ? null : asText(row[c.retailer]);
    if (amount === null) {
      skipped.push({ row: r + 1, reason: "Claim amount is not a number" });
      continue;
    }
    if (!invoiceNo && !retailer) {
      skipped.push({ row: r + 1, reason: "No invoice number or retailer" });
      continue;
    }
    claims.push({ row: r + 1, invoiceNo, retailer, product: c.product === null ? null : asText(row[c.product]), amount });
  }
  if (claims.length === 0) throw new LlmError("No claim rows could be read from this sheet.", 422);
  return {
    kind: "claims",
    fileName,
    sheetName,
    claims,
    skipped,
    dataRows,
    usage: [usage],
    columns: columnsTable(m, ["invoiceNo", "retailer", "product", "amount"], m.headerRow, shown),
  };
}

export type { ClaimsMapping };
