import { GoogleGenAI } from "@google/genai";
import type { ExtractionMeta, RateLimitInfo } from "./api-types";
import {
  extractionJsonSchema,
  extractionSchema,
  type ExtractionResult,
} from "./cheque-schema";
import { parseRateLimit, rateLimitMessage } from "./rate-limit";

/** Error with an HTTP status, so the API route can answer properly. */
export class ExtractionError extends Error {
  status: number;
  /** Only for HTTP 429: which quota ran out and how long to wait. */
  rateLimit?: RateLimitInfo;

  constructor(message: string, status = 500, rateLimit?: RateLimitInfo) {
    super(message);
    this.name = "ExtractionError";
    this.status = status;
    this.rateLimit = rateLimit;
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

export interface ExtractionOutcome {
  data: ExtractionResult;
  meta: ExtractionMeta;
}

/* ------------------------------------------------------------------ */
/* Time budget (Vercel stops the function at maxDuration = 60 s)       */
/* ------------------------------------------------------------------ */

const TOTAL_BUDGET_MS = 55_000; // whole request, including all attempts
const FIRST_ATTEMPT_TIMEOUT_MS = 15_000; // a healthy call answers within seconds
const LATER_ATTEMPT_TIMEOUT_MS = 20_000;
const MIN_REMAINING_MS = 5_000; // do not start an attempt with less time left
const RETRY_DELAY_MS = 1_000; // short pause between attempts
const ROUNDS = 3; // how many times we go through the list of models

/** Thrown by our own timer when one attempt takes too long. */
class AttemptTimeoutError extends Error {
  constructor(ms: number) {
    super(`Gemini attempt timed out after ${ms} ms`);
    this.name = "AttemptTimeoutError";
  }
}

function getStatus(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const status = (err as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

function isTimeout(err: unknown): boolean {
  return (
    err instanceof AttemptTimeoutError ||
    (err instanceof Error && err.name === "AbortError")
  );
}

/**
 * Transient = a temporary problem where trying again can help:
 * HTTP 408/5xx (Google's side), timeouts, or no HTTP status at all
 * (network failure). Client errors (wrong key, bad request, quota)
 * are NOT transient.
 */
function isTransient(err: unknown): boolean {
  const status = getStatus(err);
  return (
    status === undefined ||
    status === 408 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504
  );
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Rejects with AttemptTimeoutError if `promise` takes longer than `ms`. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AttemptTimeoutError(ms)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

interface GenerationResult {
  text: string | undefined;
  model: string;
  attempts: number;
}

/**
 * Calls Gemini within a fixed time budget. Every attempt has its own timeout.
 * - Transient error: move on to the next model (or retry the same one).
 * - Quota error (429): that model is skipped from now on (the backup model has
 *   its own quota); when every model is out of quota, the error is thrown.
 * - Wrong key / bad request on the MAIN model: stop immediately.
 *   A broken backup model is just skipped.
 */
async function generateWithRetry(
  ai: GoogleGenAI,
  models: string[],
  image: ImageInput,
): Promise<GenerationResult> {
  const startedAt = Date.now();
  const remaining = () => TOTAL_BUDGET_MS - (Date.now() - startedAt);
  const outOfQuota = new Set<string>();
  let lastError: unknown;
  let attempts = 0;

  for (let round = 0; round < ROUNDS; round++) {
    for (const model of models) {
      if (outOfQuota.has(model)) continue;

      if (remaining() < MIN_REMAINING_MS) {
        throw lastError ?? new AttemptTimeoutError(TOTAL_BUDGET_MS);
      }

      attempts++;
      const timeoutMs = Math.min(
        attempts === 1 ? FIRST_ATTEMPT_TIMEOUT_MS : LATER_ATTEMPT_TIMEOUT_MS,
        remaining() - 1_000,
      );
      const attemptStartedAt = Date.now();

      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model,
            contents: [
              { inlineData: { mimeType: image.mimeType, data: image.base64 } },
              { text: PROMPT },
            ],
            config: {
              responseMimeType: "application/json",
              responseJsonSchema: extractionJsonSchema,
              // Safety net: also stop the HTTP request itself shortly
              // after our own timer has fired.
              httpOptions: { timeout: timeoutMs + 2_000 },
            },
          }),
          timeoutMs,
        );

        console.log(
          `Gemini ok (model=${model}, attempt=${attempts}, ${Date.now() - attemptStartedAt} ms)`,
        );
        return { text: response.text, model, attempts };
      } catch (err) {
        // The full technical error stays in the server log only.
        console.error(
          `Gemini request failed (model=${model}, attempt=${attempts}, ${Date.now() - attemptStartedAt} ms):`,
          err,
        );

        if (getStatus(err) === 429) {
          outOfQuota.add(model);
          lastError = err;
          if (models.every((name) => outOfQuota.has(name))) throw err;
          continue; // try the other model, which has its own quota
        }

        if (!isTransient(err)) {
          // Wrong key, bad request, unknown model...
          if (model === models[0]) throw err;
          continue; // broken backup model: ignore it
        }

        lastError = err;

        // Short pause before the next attempt (only if time is left).
        if (remaining() > MIN_REMAINING_MS + RETRY_DELAY_MS) {
          await sleep(RETRY_DELAY_MS);
        }
      }
    }
  }

  throw lastError ?? new AttemptTimeoutError(TOTAL_BUDGET_MS);
}

export async function extractChequeFromImage(
  image: ImageInput,
): Promise<ExtractionOutcome> {
  const startedAt = Date.now();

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

  let generated: GenerationResult;
  try {
    generated = await generateWithRetry(ai, models, image);
  } catch (err) {
    const status = getStatus(err);

    if (status === 429) {
      const info = parseRateLimit(err);
      throw new ExtractionError(rateLimitMessage(info), 429, info);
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
    if (isTimeout(err)) {
      throw new ExtractionError(
        "سرویس هوش مصنوعی دیر پاسخ داد؛ چند لحظه بعد دوباره تلاش کنید.",
        504,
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

  if (!generated.text) {
    throw new ExtractionError("مدل پاسخ خالی برگرداند.", 502);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(generated.text);
  } catch {
    throw new ExtractionError("پاسخ مدل JSON معتبر نبود.", 502);
  }

  const result = extractionSchema.safeParse(parsed);
  if (!result.success) {
    console.error("Unexpected model output:", result.error);
    throw new ExtractionError("پاسخ مدل با ساختار مورد انتظار نمی‌خواند.", 502);
  }

  return {
    data: result.data,
    meta: {
      model: generated.model,
      attempts: generated.attempts,
      durationMs: Date.now() - startedAt,
    },
  };
}