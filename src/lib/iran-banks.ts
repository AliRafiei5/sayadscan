import { normalizeText } from "./normalize";

export interface BankInfo {
  code: string; // 3 digits, positions 5-7 of the Sheba
  name: string;
  keywords: string[]; // phrases that identify the bank in a bank name
}

export const IRAN_BANKS: BankInfo[] = [
  { code: "011", name: "صنعت و معدن", keywords: ["صنعت و معدن"] },
  { code: "012", name: "ملت", keywords: ["ملت"] },
  { code: "013", name: "رفاه کارگران", keywords: ["رفاه"] },
  { code: "014", name: "مسکن", keywords: ["مسکن"] },
  { code: "015", name: "سپه", keywords: ["سپه"] },
  { code: "016", name: "کشاورزی", keywords: ["کشاورزی"] },
  { code: "017", name: "ملی ایران", keywords: ["ملی"] },
  { code: "018", name: "تجارت", keywords: ["تجارت"] },
  { code: "020", name: "توسعه صادرات", keywords: ["توسعه صادرات"] },
  { code: "019", name: "صادرات ایران", keywords: ["صادرات"] },
  { code: "021", name: "پست بانک ایران", keywords: ["پست بانک"] },
  { code: "022", name: "توسعه تعاون", keywords: ["توسعه تعاون"] },
  { code: "054", name: "پارسیان", keywords: ["پارسیان"] },
  { code: "055", name: "اقتصاد نوین", keywords: ["اقتصاد نوین"] },
  { code: "056", name: "سامان", keywords: ["سامان"] },
  { code: "057", name: "پاسارگاد", keywords: ["پاسارگاد"] },
  { code: "058", name: "سرمایه", keywords: ["سرمایه"] },
  { code: "059", name: "سینا", keywords: ["سینا"] },
  { code: "061", name: "شهر", keywords: ["شهر"] },
  { code: "062", name: "آینده", keywords: ["آینده"] },
  { code: "064", name: "گردشگری", keywords: ["گردشگری"] },
  { code: "066", name: "دی", keywords: ["دی"] },
  { code: "069", name: "ایران زمین", keywords: ["ایران زمین"] },
  { code: "078", name: "خاورمیانه", keywords: ["خاورمیانه"] },
];

/** Finds a bank from the name written on the cheque (whole-word match). */
export function findBankByName(name: string): BankInfo | null {
  const text = ` ${normalizeText(name).replace(/\u200c/g, " ")} `;
  for (const bank of IRAN_BANKS) {
    if (bank.keywords.some((keyword) => text.includes(` ${keyword} `))) {
      return bank;
    }
  }
  return null;
}