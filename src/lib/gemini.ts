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

/* ------------------------------------------------------------------ */
/* Retry settings                                                      */
/* ------------------------------------------------------------------ */

const ATTEMPTS_PER_MODEL = 2;
const BASE_DELAY_MS = 1500;
// After this much time we do not start a new attempt
// (Vercel stops the function at maxDuration = 60 s).
const MAX_TOTAL_MS = 30_000;

function getStatus(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

/**
 * Transient = a temporary problem where trying again can help:
 * HTTP 5xx (Google's side) or no HTTP status at all (network failure).
 * Client errors (wrong key, bad request, quota) are NOT transient.
 */
function isTransient(err: unknown): boolean {
  const status = getStatus(err);
  return (
    status === undefined ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504
  );
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Calls Gemini. On transient errors it waits and retries (exponential
 * backoff); if one model keeps failing it moves on to the next model.
 */
async function generateWithRetry(
  ai: GoogleGenAI,
  models: string[],
  image: ImageInput,
): Promise<string | undefined> {
  const startedAt = Date.now();
  let lastError: unknown;

  for (const model of models) {
    for (let attempt = 1; attempt <= ATTEMPTS_PER_MODEL; attempt++) {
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
        return response.text;
      } catch (err) {
        lastError = err;
        // The full technical error stays in the server log only.
        console.error(
          `Gemini request failed (model=${model}, attempt=${attempt}):`,
          err,
        );

        // Retrying cannot fix a wrong key, an unknown model, or a quota limit.
        if (!isTransient(err)) throw err;

        // Too much time spent: stop instead of risking a function timeout.
        if (Date.now() - startedAt > MAX_TOTAL_MS) throw err;

        // Wait before the next attempt on the same model: 1.5 s, 3 s, ...
        if (attempt < ATTEMPTS_PER_MODEL) {
          await sleep(BASE_DELAY_MS * 2 ** (attempt - 1));
        }
      }
    }
  }

  throw lastError;
}

export async function extractChequeFromImage(
  image: ImageInput,
): Promise<ExtractionResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;
  const fallbackModel = process.env.GEMINI_FALLBACK_MODEL;

  if (!apiKey || !model) {
    throw new ExtractionError(
      "تنظیمات سرور ناقص است: GEMINI_API_KEY یا GEMINI_MODEL تعریف نشده است.",
      500,
    );
  }

  const models =
    fallbackModel && fallbackModel !== model ? [model, fallbackModel] : [model];

  const ai = new GoogleGenAI({ apiKey });

  let text: string | undefined;
  try {
    text = await generateWithRetry(ai, models, image);
  } catch (err) {
    const status = getStatus(err);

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
    if (isTransient(err)) {
      throw new ExtractionError(
        "سرویس هوش مصنوعی موقتاً شلوغ است؛ چند لحظه بعد دوباره تلاش کنید.",
        503,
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