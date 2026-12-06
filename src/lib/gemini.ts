import { GoogleGenAI } from "@google/genai";
import {
  extractionJsonSchema,
  extractionSchema,
  type ExtractionResult,
} from "./cheque-schema";

/** Error with an HTTP status, so the API route can answer properly. */
export class ExtractionError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = "ExtractionError";
    this.status = status;
  }
}

const PROMPT = `You are a careful data-entry system for Iranian bank cheques (چک صیادی).
The image is a photo or scan of a Sayad cheque. Text may be handwritten or printed, in Persian.

Rules:
1. Read ONLY what is visible. Never guess or invent anything. If a field is empty, absent or unreadable, return null as its value.
2. Convert every Persian or Arabic-Indic digit to Latin digits (for example ۱۲۳ becomes 123) in all numeric fields.
3. Keep Persian text (names, bank, amount in words, purpose) in Persian script, using the Persian letters ی and ک (not the Arabic ي and ك).
4. Dates are in the Jalali (Shamsi) calendar. Return them as YYYY/MM/DD in the Jalali calendar. Never convert them to Gregorian.
5. Do not correct the data. If the amount in digits and the amount in words disagree, return both exactly as written and mention the mismatch in notes.
6. For every field set confidence: "high" if clearly legible, "medium" if legible but with some doubt, "low" if hard to read or partly guessed.
7. If the image is not a cheque, set is_cheque to false and set every field value to null.
8. In notes, briefly describe image problems (blur, crossed-out text, stamps, cut-off edges) or return null.`;

export interface ImageInput {
  mimeType: string;
  base64: string;
}

export async function extractChequeFromImage(
  image: ImageInput,
): Promise<ExtractionResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;

  if (!apiKey || !model) {
    throw new ExtractionError(
      "تنظیمات سرور ناقص است: GEMINI_API_KEY یا GEMINI_MODEL تعریف نشده است.",
      500,
    );
  }

  const ai = new GoogleGenAI({ apiKey });

  let text: string | undefined;
  try {
    const response = await ai.models.generateContent({
      model,
      contents: [
        { inlineData: { mimeType: image.mimeType, data: image.base64 } },
        { text: PROMPT },
      ],
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: extractionJsonSchema,
      },
    });
    text = response.text;
  } catch (err) {
    // The full technical error stays in the server log only.
    console.error("Gemini request failed:", err);
    const status = (err as { status?: number }).status;

    if (status === 429) {
      throw new ExtractionError(
        "سقف درخواست پلن رایگان پر شده است؛ چند دقیقه بعد دوباره تلاش کنید.",
        429,
      );
    }
    if (status === 404) {
      throw new ExtractionError(
        "مدل انتخاب‌شده پیدا نشد؛ مقدار GEMINI_MODEL را بررسی کنید.",
        502,
      );
    }
    if (status === 400 || status === 401 || status === 403) {
      throw new ExtractionError(
        "درخواست به Gemini رد شد؛ کلید API و تنظیمات را بررسی کنید.",
        502,
      );
    }
    throw new ExtractionError("ارتباط با سرویس هوش مصنوعی ناموفق بود.", 502);
  }

  if (!text) {
    throw new ExtractionError("مدل پاسخ خالی برگرداند.", 502);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ExtractionError("پاسخ مدل JSON معتبر نبود.", 502);
  }

  const result = extractionSchema.safeParse(parsed);
  if (!result.success) {
    console.error("Unexpected model output:", result.error);
    throw new ExtractionError("پاسخ مدل با ساختار مورد انتظار نمی‌خواند.", 502);
  }

  return result.data;
}