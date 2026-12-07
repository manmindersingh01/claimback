import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseSalesRows, readWorkbook, type SalesMapping } from "./sheet";

// Reads the generated, deliberately messy register with the mapping a person would choose,
// and checks every line and the total against the answer key. No model involved.

const root = process.cwd();
const answers = JSON.parse(fs.readFileSync(path.join(root, "fixtures/answers.json"), "utf8"));

const mapping: SalesMapping = {
  isSalesRegister: true,
  headerRow: 4,
  invoiceNo: "A",
  date: "B",
  retailer: "C",
  retailerCode: "D",
  channel: "E",
  productCode: "F",
  productName: "G",
  quantity: "H",
  quantityUnit: "units",
  caseSize: null,
  taxableValue: "J",
  rate: "I",
  dateOrder: "DMY",
};

describe("parseSalesRows on the sample register", () => {
  const bytes = new Uint8Array(fs.readFileSync(path.join(root, "public/samples", answers.register.file)));
  const { raw, shown } = readWorkbook(bytes, answers.register.file);
  const { lines, skipped } = parseSalesRows(raw, shown, mapping);

  it("reads every line, skipping only the total row", () => {
    expect(lines).toHaveLength(answers.register.lines);
    expect(skipped).toEqual([{ row: raw.length, reason: "Total row" }]);
  });

  it("gets the money right to the paisa, including text cells like '12,345.60'", () => {
    const total = Math.round(lines.reduce((a, l) => a + l.taxableValue, 0) * 100);
    expect(total).toBe(Math.round(answers.register.taxableTotal * 100));
  });

  it("reads both Excel dates and text dates", () => {
    expect(lines.every((l) => /^2026-(10|11|12)-\d{2}$/.test(l.date))).toBe(true);
    expect(lines[0].date).toBe("2026-10-28");
  });
});

describe("readWorkbook refuses files it cannot use, before any model call", () => {
  const bytes = (s: string) => new TextEncoder().encode(s);

  it("names the sheet the person was uploading in the wrong-type message", () => {
    expect(() => readWorkbook(bytes("hello"), "notes.txt", "claim sheet")).toThrow("Upload the claim sheet as Excel");
    expect(() => readWorkbook(bytes("hello"), "notes.txt")).toThrow("Upload the register as Excel");
  });

  it("calls an empty or blank spreadsheet empty", () => {
    expect(() => readWorkbook(bytes(""), "empty.csv")).toThrow("The spreadsheet is empty.");
    expect(() => readWorkbook(bytes(",,\n , ,\n"), "blank.csv")).toThrow("The spreadsheet is empty.");
  });
});
