import type { ExtractionResult } from "./cheque-schema";

/** Technical details about one extraction request. */
export interface ExtractionMeta {
  model: string;
  attempts: number;
  durationMs: number;
}

/** Which Gemini quota ran out: per minute, per day, or we could not tell. */
export type RateLimitKind = "minute" | "day" | "unknown";

export interface RateLimitInfo {
  quota: RateLimitKind;
  /** How long Gemini asked us to wait (seconds), when it said so. */
  retryAfterSec?: number;
}

/** Shape of the JSON that POST /api/extract returns. */
export type ExtractApiResponse =
  | { ok: true; data: ExtractionResult; meta: ExtractionMeta }
  | { ok: false; error: string; rateLimit?: RateLimitInfo };

/** The successful variant of the API response. */
export type ExtractSuccess = Extract<ExtractApiResponse, { ok: true }>;