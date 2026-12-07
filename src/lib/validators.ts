/** Remainder of a long digit string divided by 97 (used by IBAN checks). */
function mod97(digits: string): number {
  let remainder = 0;
  for (const char of digits) {
    remainder = (remainder * 10 + Number(char)) % 97;
  }
  return remainder;
}

/* ------------------------------ Sheba (IBAN) ------------------------------ */

/** "IR" + 24 digits, and the ISO 7064 mod-97 check must give 1. */
export function isValidSheba(sheba: string): boolean {
  if (!/^IR\d{24}$/.test(sheba)) return false;
  // Move "IR" + check digits to the end; I = 18, R = 27.
  const rearranged = `${sheba.slice(4)}1827${sheba.slice(2, 4)}`;
  return mod97(rearranged) === 1;
}

/**
 * AI models often miscount long runs of the same digit (like the zeros in a
 * Sheba). If the Sheba is one digit too short or too long, try adding or
 * removing one digit inside such a run. We only suggest a fix when exactly ONE
 * candidate passes the checksum (otherwise it would be a guess).
 */
export function suggestShebaFix(sheba: string): string | null {
  const match = sheba.match(/^IR(\d+)$/);
  if (!match) return null;

  const digits = match[1];
  if (digits.length !== 23 && digits.length !== 25) return null;

  const candidates = new Set<string>();
  for (const run of digits.matchAll(/(\d)\1{2,}/g)) {
    const start = run.index ?? 0;
    if (digits.length === 23) {
      candidates.add(digits.slice(0, start) + run[1] + digits.slice(start));
    } else {
      candidates.add(digits.slice(0, start) + digits.slice(start + 1));
    }
  }

  const valid = [...candidates].filter((candidate) =>
    isValidSheba(`IR${candidate}`),
  );
  return valid.length === 1 ? `IR${valid[0]}` : null;
}

/* ----------------------- National code / legal national ID ---------------------- */

/** Iranian national code (کد ملی): 10 digits with a check digit. */
export function isValidNationalCode(code: string): boolean {
  if (!/^\d{10}$/.test(code)) return false;
  if (/^(\d)\1{9}$/.test(code)) return false; // 0000000000, 1111111111, ...

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(code[i]) * (10 - i);
  const remainder = sum % 11;
  const check = Number(code[9]);
  return remainder < 2 ? check === remainder : check === 11 - remainder;
}

/** Legal-entity national ID (شناسه ملی اشخاص حقوقی): 11 digits. */
export function isValidLegalId(code: string): boolean {
  if (!/^\d{11}$/.test(code)) return false;
  if (Number(code.slice(3, 9)) === 0) return false;

  const digits = code.split("").map(Number);
  const offset = digits[9] + 2;
  const coefficients = [29, 27, 23, 19, 17, 29, 27, 23, 19, 17];

  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (digits[i] + offset) * coefficients[i];

  let remainder = sum % 11;
  if (remainder === 10) remainder = 0;
  return remainder === digits[10];
}

export type NationalIdKind = "person" | "legal" | "unknown";

/** 10 digits = person (national code), 11 digits = company (legal ID). */
export function checkNationalId(value: string): {
  ok: boolean;
  kind: NationalIdKind;
} {
  if (/^\d{10}$/.test(value)) {
    return { ok: isValidNationalCode(value), kind: "person" };
  }
  if (/^\d{11}$/.test(value)) {
    return { ok: isValidLegalId(value), kind: "legal" };
  }
  return { ok: false, kind: "unknown" };
}

/**
 * Leading zeros are often dropped (0013542419 -> 13542419).
 * Suggest the zero-padded version only if it passes the checksum.
 */
export function suggestNationalIdFix(value: string): string | null {
  if (!/^\d{8,9}$/.test(value)) return null;
  const padded = value.padStart(10, "0");
  return isValidNationalCode(padded) ? padded : null;
}

/* ------------------------------- Jalali date ------------------------------- */

/**
 * Checks YYYY/MM/DD in the Jalali calendar: months 1-6 have up to 31 days,
 * months 7-12 up to 30. (Leap years are not checked.)
 */
export function isValidJalaliDate(value: string): boolean {
  const match = value.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1300 || year > 1500) return false;
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= (month <= 6 ? 31 : 30);
}