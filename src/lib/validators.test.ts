import { describe, expect, it } from "vitest";
import { normalizeFieldValue } from "./normalize";
import { wordsToNumber } from "./persian-number";
import {
  checkNationalId,
  isValidJalaliDate,
  isValidSheba,
  suggestNationalIdFix,
  suggestShebaFix,
} from "./validators";

describe("normalizeFieldValue", () => {
  it("converts Persian digits and removes separators in numbers", () => {
    expect(normalizeFieldValue("amount_numeric", "digits", "۱٬۴۰۲٬۰۰۰٬۰۰۰")).toBe(
      "1402000000",
    );
  });

  it("fixes Arabic letters and presentation forms", () => {
    expect(normalizeFieldValue("bank_name", "text", "بانك رفاه")).toBe("بانک رفاه");
    expect(normalizeFieldValue("branch", "text", "ک\uFEA9")).toBe("کد");
  });

  it("pads dates and accepts Persian digits", () => {
    expect(normalizeFieldValue("due_date", "date", "1404/7/5")).toBe("1404/07/05");
    expect(normalizeFieldValue("due_date", "date", "۱۴۰۴-۰۷-۲۵")).toBe("1404/07/25");
  });

  it("cleans a Sheba and maps select values", () => {
    expect(
      normalizeFieldValue("sheba", "code", "ir06 2960 0000 0010 0324 2000 01"),
    ).toBe("IR062960000000100324200001");
    expect(normalizeFieldValue("amount_unit", "select", "ریال")).toBe("rial");
    expect(normalizeFieldValue("has_signature", "select", "ندارد")).toBe("no");
  });
});

describe("Sheba", () => {
  const valid = "IR062960000000100324200001"; // well-known public example

  it("accepts a valid Sheba and rejects a wrong digit", () => {
    expect(isValidSheba(valid)).toBe(true);
    expect(isValidSheba("IR062960000000100324200002")).toBe(false);
  });

  it("rejects wrong length", () => {
    expect(isValidSheba("IR06296000000100324200001")).toBe(false);
  });

  it("repairs a dropped zero inside a run of zeros", () => {
    expect(suggestShebaFix("IR06296000000100324200001")).toBe(valid);
  });

  it("does not guess when the length is not off by one", () => {
    expect(suggestShebaFix("IR0629600000100324200001")).toBeNull();
  });
});

describe("national IDs", () => {
  it("validates a person's national code", () => {
    expect(checkNationalId("0013542419")).toEqual({ ok: true, kind: "person" });
    expect(checkNationalId("0013542418").ok).toBe(false);
  });

  it("validates a legal-entity ID", () => {
    expect(checkNationalId("10380284790")).toEqual({ ok: true, kind: "legal" });
    expect(checkNationalId("10380284791").ok).toBe(false);
  });

  it("suggests the missing leading zeros", () => {
    expect(suggestNationalIdFix("13542419")).toBe("0013542419");
    expect(suggestNationalIdFix("13542418")).toBeNull();
  });
});

describe("Jalali date", () => {
  it("accepts and rejects dates", () => {
    expect(isValidJalaliDate("1404/07/25")).toBe(true);
    expect(isValidJalaliDate("1404/06/31")).toBe(true);
    expect(isValidJalaliDate("1404/07/31")).toBe(false);
    expect(isValidJalaliDate("1404/13/01")).toBe(false);
    expect(isValidJalaliDate("14/07/25")).toBe(false);
  });
});

describe("wordsToNumber", () => {
  it("reads amounts written in words", () => {
    expect(wordsToNumber("یک میلیارد و چهارصد و دو میلیون")).toBe(1_402_000_000);
    expect(wordsToNumber("چهار میلیارد ریال")).toBe(4_000_000_000);
    expect(wordsToNumber("دو هزار و پانصد")).toBe(2500);
    expect(wordsToNumber("سیصد و بیست و پنج هزار تومان")).toBe(325_000);
    expect(wordsToNumber("هزار")).toBe(1000);
    expect(wordsToNumber("چهار صد")).toBe(400);
    expect(wordsToNumber("صد و بیست")).toBe(120);
  });

  it("returns null instead of guessing", () => {
    expect(wordsToNumber("")).toBeNull();
    expect(wordsToNumber("سلام")).toBeNull();
    expect(wordsToNumber("هزار و پانصد میلیون")).toBeNull();
  });
});