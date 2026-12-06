/**
 * Single source of truth for the data we extract from a Sayad cheque.
 * - `key`: machine name (used in JSON, CSV columns, code)
 * - `label`: Persian label shown to the user
 * - `description`: instruction for the AI model (kept in English on purpose)
 */
export const CHEQUE_FIELDS = [
  {
    key: "sayad_id",
    label: "شناسه صیاد",
    description:
      "Sayad ID (شناسه صیاد): a 16-digit number printed on the cheque. Digits only, Latin digits, no spaces.",
  },
  {
    key: "series_serial",
    label: "سری و سریال چک",
    description:
      "Cheque series and serial number (سری و سریال), exactly as printed, Latin digits. Keep any slash or separator.",
  },
  {
    key: "bank_name",
    label: "نام بانک",
    description: "Name of the bank (نام بانک) in Persian, as printed.",
  },
  {
    key: "branch",
    label: "شعبه",
    description:
      "Branch name or code (شعبه), as printed. Null if it is not on the cheque.",
  },
  {
    key: "account_number",
    label: "شماره حساب",
    description:
      "Bank account number (شماره حساب) in Latin digits. Keep dashes or dots if printed.",
  },
  {
    key: "sheba",
    label: "شماره شبا",
    description:
      "IBAN / Sheba number (شماره شبا): 'IR' followed by 24 digits, Latin characters, no spaces. Null if absent.",
  },
  {
    key: "due_date",
    label: "تاریخ سررسید",
    description:
      "Due date (تاریخ سررسید) in the Jalali (Persian) calendar, formatted as YYYY/MM/DD with Latin digits. Never convert it to the Gregorian calendar.",
  },
  {
    key: "amount_numeric",
    label: "مبلغ (عدد)",
    description:
      "Amount written in digits (مبلغ به عدد). Latin digits only, without separators, currency words or symbols.",
  },
  {
    key: "amount_words",
    label: "مبلغ (حروف)",
    description:
      "Amount written in words (مبلغ به حروف), in Persian, exactly as written on the cheque.",
  },
  {
    key: "amount_unit",
    label: "واحد مبلغ",
    description:
      "Currency unit the amount is written in: exactly 'rial' or 'toman'. Null if it is not stated.",
  },
  {
    key: "payee_name",
    label: "در وجه",
    description:
      "Name of the payee (در وجه / به نام), in Persian, as written on the cheque.",
  },
  {
    key: "payee_national_id",
    label: "کد/شناسه ملی گیرنده",
    description:
      "National ID of the payee (کد ملی یا شناسه ملی گیرنده), Latin digits only. Null if absent.",
  },
  {
    key: "purpose",
    label: "بابت",
    description:
      "Purpose of the cheque (بابت), in Persian. Null if it is blank.",
  },
  {
    key: "issuer_name",
    label: "نام صادرکننده",
    description:
      "Name of the account holder who issued the cheque (صاحب حساب / صادرکننده), in Persian.",
  },
  {
    key: "issuer_national_id",
    label: "کد/شناسه ملی صادرکننده",
    description:
      "National ID of the issuer (کد ملی یا شناسه ملی صادرکننده), Latin digits only. Null if absent.",
  },
  {
    key: "has_signature",
    label: "وجود امضا",
    description:
      "Whether a handwritten signature is present on the cheque: exactly 'yes' or 'no'.",
  },
] as const;

/** Union type of all field keys, e.g. "sayad_id" | "bank_name" | ... */
export type ChequeFieldKey = (typeof CHEQUE_FIELDS)[number]["key"];