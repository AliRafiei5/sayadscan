/**
 * Single source of truth for the data we extract from a Sayad cheque.
 * - `key`: machine name (used in JSON, CSV columns, code)
 * - `label`: Persian label shown to the user
 * - `kind`: what sort of value it is (decides the input in the review form)
 * - `description`: instruction for the AI model (kept in English on purpose)
 */
export const CHEQUE_FIELDS = [
  {
    key: "sayad_id",
    label: "شناسه صیاد",
    kind: "digits",
    description:
      "Sayad ID (شناسه صیاد): a 16-digit number printed on the cheque. Digits only, Latin digits, no spaces.",
  },
  {
    key: "series_serial",
    label: "سری و سریال چک",
    kind: "code",
    description:
      "Cheque series and serial number (سری و سریال), exactly as printed, Latin digits. Keep any slash or separator.",
  },
  {
    key: "bank_name",
    label: "نام بانک",
    kind: "text",
    description:
      "Name of the bank (نام بانک) in Persian, as printed.",
  },
  {
    key: "branch",
    label: "شعبه",
    kind: "text",
    description:
      "Branch name or code (شعبه), as printed. Null if it is not on the cheque.",
  },
  {
    key: "account_number",
    label: "شماره حساب",
    kind: "code",
    description:
      "Bank account number (شماره حساب) in Latin digits. Keep dashes or dots if printed.",
  },
  {
    key: "sheba",
    label: "شماره شبا",
    kind: "code",
    description:
      "IBAN / Sheba number (شماره شبا): 'IR' followed by 24 digits, Latin characters, no spaces. Null if absent.",
  },
  {
    key: "issuer_name",
    label: "نام صادرکننده",
    kind: "text",
    description:
      "Name of the account holder who issued the cheque (صاحب حساب / صادرکننده), in Persian.",
  },
  {
    key: "issuer_national_id",
    label: "کد/شناسه ملی صادرکننده",
    kind: "digits",
    description:
      "National code (10 digits, for a person) or legal-entity national ID (11 digits, for a company) of the account holder who ISSUED the cheque (کد/شناسه ملی صادرکننده / صاحب حساب). Latin digits only, no spaces. Do NOT confuse it with the payee's national ID (گیرنده / در وجه) or with the 16-digit Sayad ID. Null if absent or unreadable.",
  },
  {
    key: "payee_name",
    label: "در وجه",
    kind: "text",
    description:
      "Name of the payee (در وجه / به نام), in Persian, as written on the cheque.",
  },
  {
    key: "payee_national_id",
    label: "شماره/شناسه ملی - شماره اختصاصی اتباع خارجی گیرنده",
    kind: "digits",
    description:
      "National code, legal-entity national ID, or the special ID number of a foreign national, of the payee (گیرنده). Latin digits only. Null if absent.",
  },
  {
    key: "due_date",
    label: "تاریخ",
    kind: "date",
    description:
      "Date on the cheque (تاریخ / تاریخ سررسید) in the Jalali (Persian) calendar, formatted as YYYY/MM/DD with Latin digits. Never convert it to the Gregorian calendar.",
  },
  {
    key: "due_date_words",
    label: "تاریخ (حروف)",
    kind: "text",
    description:
      "The date written in words (تاریخ به حروف), in Persian, exactly as written on the cheque. Null if it is not written in words.",
  },
  {
    key: "amount_numeric",
    label: "مبلغ (عدد)",
    kind: "digits",
    description:
      "Amount written in digits (مبلغ به عدد). Latin digits only, without separators, currency words or symbols.",
  },
  {
    key: "amount_words",
    label: "مبلغ (حروف)",
    kind: "text",
    description:
      "Amount written in words (مبلغ به حروف), in Persian, exactly as written on the cheque.",
  },
  {
    key: "amount_unit",
    label: "واحد مبلغ",
    kind: "select",
    options: [
      { value: "rial", label: "ریال" },
      { value: "toman", label: "تومان" },
    ],
    description:
      "Currency unit the amount is written in: exactly 'rial' or 'toman'. Null if it is not stated.",
  },
  {
    key: "purpose",
    label: "بابت",
    kind: "text",
    description:
      "Purpose of the cheque (بابت), in Persian. Null if it is blank.",
  },
  {
    key: "has_signature",
    label: "وجود امضا",
    kind: "select",
    options: [
      { value: "yes", label: "دارد" },
      { value: "no", label: "ندارد" },
    ],
    description:
      "Whether a handwritten signature is present on the cheque: exactly 'yes' or 'no'.",
  },
] as const;

/** Union type of all field keys, e.g. "sayad_id" | "bank_name" | ... */
export type ChequeFieldKey = (typeof CHEQUE_FIELDS)[number]["key"];

/** What kind of value a field holds (decides how the form shows it). */
export type FieldKind = "text" | "digits" | "code" | "date" | "select";

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldDefinition {
  key: ChequeFieldKey;
  label: string;
  kind: FieldKind;
  description: string;
  options?: readonly FieldOption[];
}

/** The same list, typed so the UI can use `kind` and `options` safely. */
export const CHEQUE_FIELD_LIST: readonly FieldDefinition[] = CHEQUE_FIELDS;