import { normalizeText } from "./normalize";

const SMALL = new Map<string, number>(
  Object.entries({
    "صفر": 0, "یک": 1, "دو": 2, "سه": 3, "چهار": 4, "پنج": 5, "شش": 6,
    "شیش": 6, "هفت": 7, "هشت": 8, "نه": 9, "ده": 10, "یازده": 11,
    "دوازده": 12, "سیزده": 13, "چهارده": 14, "پانزده": 15, "شانزده": 16,
    "شونزده": 16, "هفده": 17, "هجده": 18, "نوزده": 19, "بیست": 20,
    "سی": 30, "چهل": 40, "پنجاه": 50, "شصت": 60, "هفتاد": 70, "هشتاد": 80,
    "نود": 90, "صد": 100, "یکصد": 100, "دویست": 200, "سیصد": 300,
    "چهارصد": 400, "پانصد": 500, "پانسد": 500, "ششصد": 600, "شیشصد": 600,
    "هفتصد": 700, "هشتصد": 800, "نهصد": 900,
  }),
);

const SCALES = new Map<string, number>(
  Object.entries({
    "هزار": 1e3,
    "میلیون": 1e6,
    "میلیارد": 1e9,
    "تریلیون": 1e12,
  }),
);

const IGNORED = new Set(["و", "ریال", "تومان", "تومن", "فقط", "مبلغ"]);

/**
 * "یک میلیارد و چهارصد و دو میلیون" -> 1402000000
 * Returns null when the text contains an unknown word or an ambiguous order.
 */
export function wordsToNumber(words: string): number | null {
  const tokens = normalizeText(words)
    .replace(/\u200c/g, " ")
    .split(" ")
    .filter(Boolean);

  let total = 0;
  let current = 0;
  let lastScale = Number.POSITIVE_INFINITY;
  let lastUnit = 0; // value of the previous word if it was 1..9
  let sawNumber = false;

  for (const token of tokens) {
    if (IGNORED.has(token)) continue;

    // "چهار صد" (written as two words) = 400
    if (token === "صد" && lastUnit > 0) {
      current += lastUnit * 99;
      lastUnit = 0;
      sawNumber = true;
      continue;
    }

    const small = SMALL.get(token);
    if (small !== undefined) {
      current += small;
      lastUnit = small >= 1 && small <= 9 ? small : 0;
      sawNumber = true;
      continue;
    }

    const scale = SCALES.get(token);
    if (scale !== undefined) {
      if (scale >= lastScale) return null; // ambiguous order
      total += (current === 0 ? 1 : current) * scale;
      current = 0;
      lastScale = scale;
      lastUnit = 0;
      sawNumber = true;
      continue;
    }

    return null; // unknown word
  }

  return sawNumber ? total + current : null;
}

/** Which currency does the amount in words mention? */
export function unitFromWords(words: string): "rial" | "toman" | null {
  const text = normalizeText(words);
  if (text.includes("تومان") || text.includes("تومن")) return "toman";
  if (text.includes("ریال")) return "rial";
  return null;
}