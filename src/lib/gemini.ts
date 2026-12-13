import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import type { ExtractionMeta, RateLimitInfo } from "./api-types";
import {
  extractionJsonSchema,
  extractionSchema,
  type ExtractionResult,
} from "./cheque-schema";
import {
  UNUSABLE_COOLDOWN_MS,
  cooldownMs,
  orderByAvailability,
  parseModelList,
  pickQuotaInfo,
  startCooldown,
} from "./model-chain";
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
const FIRST_ATTEMPT_TIMEOUT_MS = 25_000; // a healthy call answers within seconds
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

/** Thrown when every model in the chain is out of quota. */
class QuotaExhaustedError extends Error {
  info: RateLimitInfo;

  constructor(info: RateLimitInfo) {
    super("All models are out of quota");
    this.name = "QuotaExhaustedError";
    this.info = info;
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

/**
 * How hard the model "thinks" before answering. Reading a cheque does not need
 * a long chain of thought, and the default of the newest models (high) is slow,
 * so we use "low". It can be changed with GEMINI_THINKING_LEVEL (low, medium,
 * high); "low" is supported by every model in our chain.
 */
function thinkingLevelFromEnv(value: string | undefined): ThinkingLevel {
  switch ((value ?? "").trim().toLowerCase()) {
    case "medium":
      return ThinkingLevel.MEDIUM;
    case "high":
      return ThinkingLevel.HIGH;
    default:
      return ThinkingLevel.LOW;
  }
}

interface GenerationResult {
  text: string | undefined;
  model: string;
  attempts: number;
}

/**
 * Tries the models in order, within a fixed time budget (each attempt has its
 * own timeout):
 * - Quota error (429): that model is skipped and put on a cooldown, so the next
 *   requests do not waste a call on it. The next model has its own quota.
 * - Model not found / no permission / bad request (400, 401, 403, 404): that
 *   model is skipped for this request (404 and 403 also get a cooldown).
 * - Temporary error (5xx, timeout, network): pause briefly and try again or
 *   move on to the next model.
 * When nothing is left, the most useful error is thrown.
 */
async function generateWithRetry(
  ai: GoogleGenAI,
  models: string[],
  image: ImageInput,
  thinkingLevel: ThinkingLevel,
): Promise<GenerationResult> {
  const startedAt = Date.now();
  const remaining = () => TOTAL_BUDGET_MS - (Date.now() - startedAt);
  const skipped = new Set<string>(); // out of quota or unusable, in this request
  const quotaInfos: RateLimitInfo[] = [];
  let transientError: unknown;
  let fatalError: unknown;
  let attempts = 0;

  // A temporary error wins (trying again soon may work), then quota, then the rest.
  const finalError = (): unknown => {
    if (transientError !== undefined) return transientError;
    const quota = pickQuotaInfo(quotaInfos);
    if (quota) return new QuotaExhaustedError(quota);
    return fatalError ?? new AttemptTimeoutError(TOTAL_BUDGET_MS);
  };

  for (let round = 0; round < ROUNDS; round++) {
    for (const model of models) {
      if (skipped.has(model)) continue;
      if (remaining() < MIN_REMAINING_MS) throw finalError();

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
              thinkingConfig: { thinkingLevel },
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
        const status = getStatus(err);

        if (status === 429) {
          const info = parseRateLimit(err);
          quotaInfos.push(info);
          skipped.add(model);
          startCooldown(model, cooldownMs(info));
          continue;
        }

        if (!isTransient(err)) {
          fatalError ??= err;
          skipped.add(model);
          if (status === 403 || status === 404) {
            startCooldown(model, UNUSABLE_COOLDOWN_MS);
          }
          continue;
        }

        transientError = err;
        if (remaining() > MIN_REMAINING_MS + RETRY_DELAY_MS) {
          await sleep(RETRY_DELAY_MS);
        }
      }
    }

    if (models.every((name) => skipped.has(name))) break; // nothing left to try
  }

  throw finalError();
}

export async function extractChequeFromImage(
  image: ImageInput,
): Promise<ExtractionOutcome> {
  const startedAt = Date.now();

  const apiKey = process.env.GEMINI_API_KEY;
  const chain = parseModelList(
    process.env.GEMINI_MODELS,
    process.env.GEMINI_MODEL,
    process.env.GEMINI_FALLBACK_MODEL,
  );

  if (!apiKey || chain.length === 0) {
    throw new ExtractionError(
      "تنظیمات سرور ناقص است: GEMINI_API_KEY یا GEMINI_MODELS تعریف نشده است.",
      500,
    );
  }

  const ai = new GoogleGenAI({ apiKey });
  const thinkingLevel = thinkingLevelFromEnv(process.env.GEMINI_THINKING_LEVEL);

  let generated: GenerationResult;
  try {
    generated = await generateWithRetry(
      ai,
      orderByAvailability(chain),
      image,
      thinkingLevel,
    );
  } catch (err) {
    if (err instanceof QuotaExhaustedError) {
      throw new ExtractionError(rateLimitMessage(err.info), 429, err.info);
    }

    const status = getStatus(err);

    if (status === 404) {
      throw new ExtractionError(
        "مدل‌های تنظیم‌شده پیدا نشدند؛ مقدار GEMINI_MODELS را بررسی کنید.",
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