import { describe, expect, it } from "vitest";
import { parseRateLimit, rateLimitMessage } from "./rate-limit";

// Shaped like real Gemini 429 bodies (the SDK escapes the quotes inside the message).
const dailyBody = JSON.stringify({
  error: {
    code: 429,
    status: "RESOURCE_EXHAUSTED",
    details: [
      {
        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
        violations: [
          { quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaValue: "20" },
        ],
      },
      { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "34s" },
    ],
  },
});

const minuteBody = JSON.stringify({
  error: {
    code: 429,
    status: "RESOURCE_EXHAUSTED",
    details: [
      {
        violations: [
          { quotaId: "GenerateContentInputTokensPerModelPerMinute-FreeTier" },
          { quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" },
        ],
      },
      { retryDelay: "12.4s" },
    ],
  },
});

describe("parseRateLimit", () => {
  it("recognizes a daily quota", () => {
    expect(parseRateLimit(new Error(dailyBody))).toEqual({ quota: "day", retryAfterSec: 34 });
  });

  it("recognizes a per-minute quota and rounds the delay up", () => {
    expect(parseRateLimit(new Error(minuteBody))).toEqual({ quota: "minute", retryAfterSec: 13 });
  });

  it("works when the body is escaped inside a string", () => {
    const escaped = JSON.stringify(dailyBody); // quotes become \"
    expect(parseRateLimit(new Error(escaped)).quota).toBe("day");
  });

  it("reads the human sentence when there is no JSON delay", () => {
    expect(parseRateLimit(new Error("Quota exceeded. Please retry in 38.04s."))).toEqual({
      quota: "unknown",
      retryAfterSec: 39,
    });
  });

  it("says unknown when nothing matches", () => {
    expect(parseRateLimit(new Error("boom"))).toEqual({ quota: "unknown", retryAfterSec: undefined });
    expect(parseRateLimit(undefined).quota).toBe("unknown");
  });
});

describe("rateLimitMessage", () => {
  it("tells daily and per-minute limits apart", () => {
    expect(rateLimitMessage({ quota: "day" })).toContain("روزانه");
    expect(rateLimitMessage({ quota: "minute", retryAfterSec: 30 })).toContain("30 ثانیه");
    expect(rateLimitMessage({ quota: "unknown" })).toContain("پلن رایگان");
  });
});