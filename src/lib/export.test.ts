import { describe, expect, it } from "vitest";
import { CHEQUE_FIELD_LIST } from "./cheque-fields";
import { CSV_BOM, buildChequesSheet, buildFieldsSheet, csvEscape, toCsv, toJson, toXlsx } from "./export";
import type { ChequeConfidence, ChequeRecord, ChequeValues } from "./records";

function makeRecord(overrides: Partial<ChequeValues> = {}): ChequeRecord {
  const values = {} as ChequeValues;
  const confidence = {} as ChequeConfidence;
  for (const field of CHEQUE_FIELD_LIST) {
    values[field.key] = "";
    confidence[field.key] = "high";
  }
  Object.assign(values, {
    sayad_id: "1234567890123456",
    series_serial: "123456/789",
    bank_name: "بانک نمونه",
    due_date: "1404/07/25",
    amount_numeric: "1402000000",
    amount_unit: "rial",
    payee_national_id: "0013542419",
    has_signature: "yes",
  });
  Object.assign(values, overrides);
  return {
    id: "record-1",
    confirmedAt: "2026-12-07T10:00:00.000Z",
    model: "test-model",
    values,
    original: { ...values, bank_name: "بانک نمونه (مدل)" },
    confidence,
    validation: { errors: 1, warnings: 2 },
    acknowledgedErrors: true,
  };
}

describe("csvEscape", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvEscape("a,b")).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape("line1\nline2")).toBe('"line1\nline2"');
    expect(csvEscape("plain")).toBe("plain");
  });

  it("neutralizes spreadsheet formulas", () => {
    expect(csvEscape("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(csvEscape("@cmd")).toBe("'@cmd");
  });
});

describe("toCsv", () => {
  it("starts with a BOM, keeps IDs as text and uses CRLF", () => {
    const csv = toCsv([makeRecord()]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv).toContain("1234567890123456");
    expect(csv).toContain("0013542419"); // leading zeros kept
    expect(csv).toContain("ریال"); // select code shown as a Persian word
    expect(csv.split("\r\n").length).toBe(3); // header + 1 row + trailing empty
  });
});

describe("sheets", () => {
  it("main sheet has one row per cheque and numeric amounts", () => {
    const sheet = buildChequesSheet([makeRecord(), makeRecord()]);
    expect(sheet.rows.length).toBe(2);
    expect(sheet.rows[0].length).toBe(sheet.columns.length);
    expect(sheet.rows[0].includes(1402000000)).toBe(true);
  });

  it("tidy sheet has one row per cheque and field", () => {
    const sheet = buildFieldsSheet([makeRecord(), makeRecord()]);
    expect(sheet.rows.length).toBe(2 * CHEQUE_FIELD_LIST.length);
    expect(sheet.rows[0].length).toBe(sheet.columns.length);
  });
});

describe("toXlsx", () => {
  it("produces a ZIP with the expected parts and text cells", () => {
    const bytes = toXlsx([makeRecord()]);
    expect(bytes[0]).toBe(0x50); // "P"
    expect(bytes[1]).toBe(0x4b); // "K"
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("xl/worksheets/sheet1.xml");
    expect(text).toContain("xl/worksheets/sheet2.xml");
    expect(text).toContain("1234567890123456");
    expect(text).toContain('rightToLeft="1"');
  });
});

describe("toJson", () => {
  it("keeps the model's original answers", () => {
    const json = JSON.parse(toJson([makeRecord()], "2026-12-07T10:00:00.000Z"));
    expect(json.count).toBe(1);
    expect(json.records[0].original.bank_name).toBe("بانک نمونه (مدل)");
  });
});