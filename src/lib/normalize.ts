import type { ChequeFieldKey, FieldKind } from "./cheque-fields";

/** ۱۲۳ (Persian) and ١٢٣ (Arabic-Indic) -> 123 */
export function toLatinDigits(text: string): string {
  return text
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

/**
 * Cleans Persian text:
 * - NFKC turns presentation forms (like the isolated "ﺪ") into normal letters
 * - Arabic ي / ى / ك become Persian ی / ک
 * - removes invisible direction marks, tatweel and diacritics
 * - collapses repeated spaces
 */
export function normalizeText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u064A\u0649]/g, "\u06CC")
    .replace(/\u0643/g, "\u06A9")
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/[\u0640\u064B-\u065F\u0670]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const UNIT_MAP: Record<string, string> = {
  rial: "rial",
  "ریال": "rial",
  toman: "toman",
  "تومان": "toman",
  "تومن": "toman",
};

const SIGNATURE_MAP: Record<string, string> = {
  yes: "yes",
  no: "no",
  "بله": "yes",
  "دارد": "yes",
  "خیر": "no",
  "ندارد": "no",
};

/** Normalizes one field value according to its kind. Always safe and deterministic. */
export function normalizeFieldValue(
  key: ChequeFieldKey,
  kind: FieldKind,
  raw: string,
): string {
  const value = normalizeText(raw);
  if (value === "") return "";

  switch (kind) {
    case "digits":
      // Latin digits only; thousands separators and spaces are removed.
      return toLatinDigits(value).replace(/[\s,\u060C\u066C.]/g, "");

    case "date": {
      const latin = toLatinDigits(value)
        .replace(/\s/g, "")
        .replace(/[-.\u066B]/g, "/");
      const match = latin.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
      return match
        ? `${match[1]}/${match[2].padStart(2, "0")}/${match[3].padStart(2, "0")}`
        : latin;
    }

    case "code": {
      const latin = toLatinDigits(value);
      return key === "sheba"
        ? latin.replace(/[\s-]/g, "").toUpperCase()
        : latin;
    }

    case "select": {
      const lower = value.toLowerCase();
      const map = key === "amount_unit" ? UNIT_MAP : SIGNATURE_MAP;
      return map[lower] ?? lower;
    }

    default:
      return value;
  }
}