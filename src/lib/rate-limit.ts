import type { RateLimitInfo, RateLimitKind } from "./api-types";

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    // JSON.stringify(undefined) returns undefined, so fall back to String().
    return JSON.stringify(err) ?? String(err);
  } catch {
    return String(err);
  }
}

/**
 * Reads a Gemini 429 error. Google describes the exhausted quota in the error
 * body, for example "GenerateRequestsPerDayPerProjectPerModel-FreeTier" (daily)
 * or "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" (per minute), and
 * often adds "retryDelay": "34s".
 */
export function parseRateLimit(err: unknown): RateLimitInfo {
  // The SDK puts the JSON body in the message, with escaped quotes (\").
  const text = errorText(err).replace(/\\/g, "");

  let quota: RateLimitKind = "unknown";
  if (/PerDay/i.test(text)) quota = "day";
  else if (/PerMinute/i.test(text)) quota = "minute";

  const delay =
    text.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i) ??
    text.match(/retry in (\d+(?:\.\d+)?)s/i);

  return {
    quota,
    retryAfterSec: delay ? Math.ceil(Number(delay[1])) : undefined,
  };
}

/** The Persian message shown to the user for each kind of limit. */
export function rateLimitMessage(info: RateLimitInfo): string {
  if (info.quota === "day") {
    return "سقف روزانهٔ پلن رایگان برای این مدل پر شده است. تا ریست سهمیه (معمولاً نیمهٔ شب به وقت Pacific) صبر کنید یا در تنظیمات سرور مدل دیگری انتخاب کنید.";
  }
  if (info.quota === "minute") {
    const wait =
      info.retryAfterSec !== undefined
        ? ` حدود ${info.retryAfterSec} ثانیه`
        : " کمی";
    return `سقف تعداد درخواست در دقیقه پر شده است؛${wait} بعد دوباره تلاش کنید.`;
  }
  return "سقف درخواست پلن رایگان پر شده است؛ کمی بعد دوباره تلاش کنید.";
}