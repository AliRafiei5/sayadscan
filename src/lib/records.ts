import { CHEQUE_FIELD_LIST, type ChequeFieldKey } from "./cheque-fields";
import type { ExtractionResult, FieldResult } from "./cheque-schema";
import { normalizeFieldValue } from "./normalize";

export type ConfidenceLevel = FieldResult["confidence"];

/** One text value per field (empty string = no value). */
export type ChequeValues = Record<ChequeFieldKey, string>;

export type ChequeConfidence = Record<ChequeFieldKey, ConfidenceLevel>;

/** How many validation problems were still open when the reviewer confirmed. */
export interface ValidationSummary {
  errors: number;
  warnings: number;
}

/**
 * A cheque that a human has reviewed and approved.
 * We keep both what the model returned and the final values, so we can later
 * measure how often the model was right (and how reliable its confidence is).
 */
export interface ChequeRecord {
  id: string;
  confirmedAt: string; // ISO date-time
  model: string;
  values: ChequeValues; // approved by the reviewer (normalized)
  original: ChequeValues; // the model's answer after normalization
  confidence: ChequeConfidence; // the model's confidence per field
  validation: ValidationSummary; // open problems at confirmation time
  acknowledgedErrors: boolean; // reviewer confirmed despite validation errors
}

/** Applies the deterministic clean-up (digits, letters, dates) to every field. */
export function normalizeValues(values: ChequeValues): ChequeValues {
  const result = {} as ChequeValues;
  for (const field of CHEQUE_FIELD_LIST) {
    result[field.key] = normalizeFieldValue(
      field.key,
      field.kind,
      values[field.key],
    );
  }
  return result;
}

/** Model answer -> normalized strings for the form (null becomes ""). */
export function toFormValues(result: ExtractionResult): ChequeValues {
  const raw = {} as ChequeValues;
  for (const field of CHEQUE_FIELD_LIST) {
    raw[field.key] = result.fields[field.key].value ?? "";
  }
  return normalizeValues(raw);
}

export function toConfidenceMap(result: ExtractionResult): ChequeConfidence {
  const map = {} as ChequeConfidence;
  for (const field of CHEQUE_FIELD_LIST) {
    map[field.key] = result.fields[field.key].confidence;
  }
  return map;
}

/** Unique id for a record (works even where crypto.randomUUID is missing). */
export function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}