import {
  CHEQUE_FIELD_LIST,
  type FieldDefinition,
  type FieldKind,
} from "./cheque-fields";
import type { ChequeRecord } from "./records";
import { buildXlsx, type XlsxCell, type XlsxColumn, type XlsxSheet } from "./xlsx-writer";

const CONFIDENCE_LABEL = { high: "بالا", medium: "متوسط", low: "پایین" } as const;

/** Reads a value defensively (old or damaged records may lack a field). */
function valueOf(values: ChequeRecord["values"], field: FieldDefinition): string {
  return values[field.key] ?? "";
}

/** How many fields the reviewer changed compared with the model's answer. */
export function countEdited(record: ChequeRecord): number {
  return CHEQUE_FIELD_LIST.filter(
    (field) => valueOf(record.values, field) !== valueOf(record.original, field),
  ).length;
}

/** Value as a person reads it: select codes become Persian words. */
function displayValue(field: FieldDefinition, value: string): string {
  if (field.kind !== "select") return value;
  return field.options?.find((option) => option.value === value)?.label ?? value;
}

function widthFor(field: FieldDefinition): number {
  const byKind: Record<FieldKind, number> = {
    text: 24,
    digits: 20,
    code: 28,
    date: 14,
    select: 12,
  };
  return field.key === "sheba" ? 30 : byKind[field.kind];
}

/** Amounts become real numbers (so Excel can sum them); everything else stays text. */
function cellFor(field: FieldDefinition, value: string): XlsxCell {
  if (value === "") return null;
  if (field.key === "amount_numeric" && /^\d{1,15}$/.test(value)) {
    return Number(value);
  }
  return displayValue(field, value);
}

/** Sheet 1: one row per cheque with the final (approved) values. */
export function buildChequesSheet(records: ChequeRecord[]): XlsxSheet {
  const columns: XlsxColumn[] = [
    { header: "ردیف", width: 7 },
    ...CHEQUE_FIELD_LIST.map((field) => ({
      header: field.label,
      width: widthFor(field),
      money: field.key === "amount_numeric",
    })),
    { header: "تاریخ تأیید (UTC)", width: 24 },
    { header: "مدل", width: 24 },
    { header: "فیلدهای ویرایش‌شده", width: 12 },
    { header: "خطای باقی‌مانده", width: 12 },
    { header: "هشدار باقی‌مانده", width: 12 },
    { header: "تأیید با وجود خطا", width: 14 },
  ];

  const rows: XlsxCell[][] = records.map((record, index) => [
    index + 1,
    ...CHEQUE_FIELD_LIST.map((field) =>
      cellFor(field, valueOf(record.values, field)),
    ),
    record.confirmedAt,
    record.model,
    countEdited(record),
    record.validation?.errors ?? 0,
    record.validation?.warnings ?? 0,
    record.acknowledgedErrors ? "بله" : "خیر",
  ]);

  return { name: "چک‌ها", columns, rows };
}

/**
 * Sheet 2 ("tidy data"): one row per cheque AND field, with the model's
 * answer next to the approved value. This is the table used to measure
 * accuracy per field and how reliable the model's confidence is.
 */
export function buildFieldsSheet(records: ChequeRecord[]): XlsxSheet {
  const columns: XlsxColumn[] = [
    { header: "ردیف چک", width: 9 },
    { header: "شناسهٔ رکورد", width: 38 },
    { header: "کلید فیلد", width: 20 },
    { header: "عنوان فیلد", width: 22 },
    { header: "مقدار مدل", width: 30 },
    { header: "مقدار نهایی", width: 30 },
    { header: "اطمینان مدل", width: 12 },
    { header: "ویرایش‌شده؟", width: 12 },
  ];

  const rows: XlsxCell[][] = [];
  records.forEach((record, index) => {
    for (const field of CHEQUE_FIELD_LIST) {
      const modelValue = valueOf(record.original, field);
      const finalValue = valueOf(record.values, field);
      rows.push([
        index + 1,
        record.id,
        field.key,
        field.label,
        modelValue === "" ? null : modelValue,
        finalValue === "" ? null : finalValue,
        CONFIDENCE_LABEL[record.confidence?.[field.key]] ?? "",
        modelValue !== finalValue ? "بله" : "خیر",
      ]);
    }
  });

  return { name: "جزئیات فیلدها", columns, rows };
}

/* --------------------------------- XLSX --------------------------------- */

/** Bytes of an Excel file with two sheets (right-to-left). */
export function toXlsx(records: ChequeRecord[]) {
  return buildXlsx([buildChequesSheet(records), buildFieldsSheet(records)], {
    rightToLeft: true,
  });
}

/* ---------------------------------- CSV ---------------------------------- */

// Excel needs this "byte order mark" to open a UTF-8 file with Persian text correctly.
export const CSV_BOM = "\uFEFF";

function cellText(cell: XlsxCell): string {
  if (cell === null) return "";
  return typeof cell === "number" ? String(cell) : cell;
}

/**
 * Quotes a CSV value when needed. Values starting with = + - @ could be run as
 * formulas when the file is opened in Excel ("CSV injection"), so we prefix them with '.
 */
export function csvEscape(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV text (UTF-8 with BOM) of the main table. */
export function toCsv(records: ChequeRecord[]): string {
  const sheet = buildChequesSheet(records);
  const lines = [
    sheet.columns.map((column) => csvEscape(column.header)).join(","),
    ...sheet.rows.map((row) => row.map((cell) => csvEscape(cellText(cell))).join(",")),
  ];
  return CSV_BOM + lines.join("\r\n") + "\r\n";
}

/* ---------------------------------- JSON ---------------------------------- */

/** Complete data (including the model's original answers) for backup and analysis. */
export function toJson(records: ChequeRecord[], exportedAt: string): string {
  return JSON.stringify(
    { app: "SayadScan", format: 1, exportedAt, count: records.length, records },
    null,
    2,
  );
}