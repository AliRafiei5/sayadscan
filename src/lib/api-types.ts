import type { ExtractionResult } from "./cheque-schema";

/** Technical details about one extraction request. */
export interface ExtractionMeta {
  model: string;
  attempts: number;
  durationMs: number;
}

/** Shape of the JSON that POST /api/extract returns. */
export type ExtractApiResponse =
  | { ok: true; data: ExtractionResult; meta: ExtractionMeta }
  | { ok: false; error: string };

/** The successful variant of the API response. */
export type ExtractSuccess = Extract<ExtractApiResponse, { ok: true }>;