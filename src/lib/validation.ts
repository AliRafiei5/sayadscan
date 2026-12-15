import { CHEQUE_FIELD_LIST, type ChequeFieldKey } from "./cheque-fields";
import { findBankByName } from "./iran-banks";
import { unitFromWords, wordsToNumber } from "./persian-number";
import { normalizeValues, type ChequeValues } from "./records";
import {
  checkNationalId,
  isValidJalaliDate,
  isValidSheba,
  suggestNationalIdFix,
  suggestShebaFix,
} from "./validators";

export type Severity = "error" | "warning";

/** A one-click fix the user can apply. */
export interface Suggestion {
  value: string;
  label: string;
}

export interface Issue {
  severity: Severity;
  message: string;
  suggestion?: Suggestion;
}

export type FieldIssues = Partial<Record<ChequeFieldKey, Issue[]>>;

const REQUIRED_FIELDS: readonly ChequeFieldKey[] = [
  "series_serial",
  "bank_name",
  "due_date",
  "amount_numeric",
  "amount_words",
  "payee_name",
  "issuer_name",
];

const UNIT_LABEL = { rial: "ریال", toman: "تومان" } as const;

const fa = (value: number) => value.toLocaleString("fa-IR");

function looksLikeNationalId(digits: string): boolean {
  return (digits.length === 10 || digits.length === 11) && checkNationalId(digits).ok;
}

/**
 * Checks all fields of one cheque. Values are normalized first, so what the
 * user types (for example Persian digits) is judged fairly.
 */
export function validateCheque(values: ChequeValues): FieldIssues {
  const n = normalizeValues(values);
  const issues: FieldIssues = {};

  const add = (key: ChequeFieldKey, issue: Issue) => {
    (issues[key] ??= []).push(issue);
  };

  /* ---- Empty important fields ---- */
  for (const key of REQUIRED_FIELDS) {
    if (n[key] === "") {
      add(key, {
        severity: "warning",
        message: "این فیلد خالی است؛ اگر روی چک نوشته شده، وارد کنید.",
      });
    }
  }

  /* ---- Select fields must hold a known option ---- */
  for (const field of CHEQUE_FIELD_LIST) {
    if (field.kind !== "select" || n[field.key] === "") continue;
    const allowed = (field.options ?? []).map((option) => option.value);
    if (!allowed.includes(n[field.key])) {
      add(field.key, {
        severity: "error",
        message: "مقدار باید یکی از گزینه‌های فهرست باشد.",
      });
    }
  }

  /* ---- Sayad ID ---- */
  if (n.sayad_id === "") {
    add("sayad_id", {
      severity: "warning",
      message: "شناسه صیاد خالی است؛ چک صیادی باید شناسهٔ ۱۶ رقمی داشته باشد.",
    });
  } else if (!/^\d{16}$/.test(n.sayad_id)) {
    add("sayad_id", {
      severity: "error",
      message: `شناسه صیاد باید دقیقاً ۱۶ رقم باشد (الان ${fa(n.sayad_id.length)} کاراکتر است).`,
    });
  }

  /* ---- Sheba ---- */
  const shebaIsValid = isValidSheba(n.sheba);
  if (n.sheba !== "") {
    if (shebaIsValid) {
      const bank = findBankByName(n.bank_name);
      const shebaBankCode = n.sheba.slice(4, 7);
      if (bank && bank.code !== shebaBankCode) {
        const message = `کد بانک در شبا (${shebaBankCode}) با «${n.bank_name}» (کد ${bank.code}) نمی‌خواند.`;
        add("sheba", { severity: "warning", message });
        add("bank_name", { severity: "warning", message });
      }
    } else {
      const fix = suggestShebaFix(n.sheba);
      add("sheba", {
        severity: "error",
        message: fix
          ? "شبا معتبر نیست (طول یا checksum). اصلاح پیشنهادی زیر کنترل checksum را پاس می‌کند."
          : "شبا معتبر نیست: باید IR و ۲۴ رقم باشد و کنترل mod-97 را پاس کند.",
        suggestion: fix ? { value: fix, label: "اعمال اصلاح" } : undefined,
      });
    }
  }

  /* ---- Account number ---- */
  if (n.account_number !== "") {
    const digitsOnly = n.account_number.replace(/\D/g, "");
    const accountDigits = digitsOnly.replace(/^0+/, "");

    if (looksLikeNationalId(digitsOnly)) {
      add("account_number", {
        severity: "warning",
        message:
          "این عدد شبیه یک کد/شناسه ملی معتبر است؛ شاید در فیلد اشتباه ثبت شده باشد.",
      });
    }

    if (shebaIsValid && accountDigits !== "") {
      const shebaAccount = n.sheba.slice(7).replace(/^0+/, "");
      if (
        !shebaAccount.endsWith(accountDigits) &&
        !accountDigits.endsWith(shebaAccount)
      ) {
        add("account_number", {
          severity: "warning",
          message:
            "شمارهٔ حساب با انتهای شبا نمی‌خواند؛ یکی از این دو ممکن است اشتباه خوانده شده باشد (در بعضی بانک‌ها قالب این دو متفاوت است).",
        });
      }
    }
  }

  /* ---- National IDs ---- */
  for (const key of ["issuer_national_id", "payee_national_id"] as const) {
    const value = n[key];
    if (value === "") continue;

    if (!/^\d+$/.test(value)) {
      add(key, { severity: "error", message: "فقط رقم مجاز است." });
      continue;
    }
    if (checkNationalId(value).ok) continue;

    const fix = suggestNationalIdFix(value);
    if (fix) {
      add(key, {
        severity: "error",
        message: `کد ملی ${fa(value.length)} رقمی است؛ احتمالاً صفرهای ابتدایی افتاده و نسخهٔ زیر checksum را پاس می‌کند.`,
        suggestion: { value: fix, label: "اعمال اصلاح" },
      });
    } else if (value.length === 10 || value.length === 11) {
      add(key, {
        severity: "error",
        message:
          "رقم کنترل کد/شناسه ملی درست نیست؛ احتمالاً یک رقم اشتباه خوانده شده است.",
      });
    } else {
      add(key, {
        severity: "warning",
        message: `طول این عدد (${fa(value.length)} رقم) با کد ملی (۱۰ رقم) یا شناسهٔ ملی حقوقی (۱۱ رقم) نمی‌خواند. اگر این شمارهٔ اختصاصی اتباع خارجی است، همین مقدار را نگه دارید.`,
      });
    }
  }

  /* ---- Due date ---- */
  if (n.due_date !== "" && !isValidJalaliDate(n.due_date)) {
    add("due_date", {
      severity: "error",
      message: "تاریخ شمسی نامعتبر است؛ قالب درست YYYY/MM/DD است (مثلاً 1404/07/25).",
    });
  }

  /* ---- Amount in digits and in words ---- */
  const numeric = n.amount_numeric;
  const numericIsDigits = /^\d+$/.test(numeric);

  if (numeric !== "") {
    if (!numericIsDigits) {
      add("amount_numeric", { severity: "error", message: "مبلغ عددی فقط باید رقم باشد." });
    } else if (Number(numeric) === 0) {
      add("amount_numeric", { severity: "error", message: "مبلغ صفر است." });
    } else if (numeric.length > 15) {
      add("amount_numeric", {
        severity: "warning",
        message: "مبلغ بسیار بزرگ است؛ تعداد رقم‌ها را بررسی کنید.",
      });
    }
  }

  if (numericIsDigits && numeric.length <= 15 && n.amount_words !== "") {
    const numericValue = Number(numeric);
    const wordsValue = wordsToNumber(n.amount_words);

    if (wordsValue === null) {
      add("amount_words", {
        severity: "warning",
        message:
          "نتوانستم مبلغ حروفی را به عدد تبدیل کنم؛ خودتان آن را با مبلغ عددی مقایسه کنید.",
      });
    } else if (wordsValue !== numericValue) {
      const tenTimes =
        wordsValue * 10 === numericValue || numericValue * 10 === wordsValue;
      const message = `مبلغ عددی (${fa(numericValue)}) با مبلغ حروفی (${fa(wordsValue)}) نمی‌خواند.${
        tenTimes
          ? " اختلاف دقیقاً ۱۰ برابر است؛ شاید یکی ریال و دیگری تومان نوشته شده."
          : ""
      }`;
      add("amount_numeric", { severity: "error", message });
      add("amount_words", { severity: "error", message });
    }
  }

  /* ---- Currency unit ---- */
  const wordsUnit = unitFromWords(n.amount_words);
  if (n.amount_unit === "") {
    add("amount_unit", {
      severity: "warning",
      message: "واحد مبلغ (ریال یا تومان) مشخص نیست.",
      suggestion: wordsUnit
        ? { value: wordsUnit, label: `اعمال: ${UNIT_LABEL[wordsUnit]}` }
        : undefined,
    });
  } else if (wordsUnit && n.amount_unit in UNIT_LABEL && wordsUnit !== n.amount_unit) {
    add("amount_unit", {
      severity: "warning",
      message: `در مبلغ حروفی «${UNIT_LABEL[wordsUnit]}» نوشته شده ولی واحد انتخاب‌شده «${UNIT_LABEL[n.amount_unit as keyof typeof UNIT_LABEL]}» است.`,
    });
  }

  /* ---- Signature ---- */
  if (n.has_signature === "no") {
    add("has_signature", { severity: "warning", message: "روی چک امضا دیده نشده است." });
  }

  return issues;
}

export function countIssues(issues: FieldIssues): {
  errors: number;
  warnings: number;
} {
  let errors = 0;
  let warnings = 0;
  for (const list of Object.values(issues)) {
    for (const issue of list ?? []) {
      if (issue.severity === "error") errors++;
      else warnings++;
    }
  }
  return { errors, warnings };
}