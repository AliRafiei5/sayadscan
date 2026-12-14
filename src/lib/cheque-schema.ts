import { z } from "zod";
import { CHEQUE_FIELDS, type ChequeFieldKey } from "./cheque-fields";

export const CONFIDENCE_LEVELS = ["high", "medium", "low"] as const;

/* ------------------------------------------------------------------ */
/* 1) Zod schema: validates the model's answer on our server           */
/* ------------------------------------------------------------------ */

const fieldResultSchema = z.object({
  value: z.string().nullable(),
  confidence: z.enum(CONFIDENCE_LEVELS),
});

const fieldsShape = Object.fromEntries(
  CHEQUE_FIELDS.map((field) => [field.key, fieldResultSchema]),
) as Record<ChequeFieldKey, typeof fieldResultSchema>;

export const extractionSchema = z.object({
  is_cheque: z.boolean(),
  fields: z.object(fieldsShape),
  notes: z.string().nullable(),
});

export type FieldResult = z.infer<typeof fieldResultSchema>;
export type ExtractionResult = z.infer<typeof extractionSchema>;

/* ------------------------------------------------------------------ */
/* 2) JSON Schema: sent to Gemini so its answer has exactly this shape */
/* ------------------------------------------------------------------ */

const fieldProperties = Object.fromEntries(
  CHEQUE_FIELDS.map((field) => [
    field.key,
    {
      type: "object",
      description: field.description,
      properties: {
        value: {
          type: ["string", "null"],
          description:
            "The value read from the cheque, or null if the field is empty, absent or unreadable.",
        },
        confidence: {
          type: "string",
          enum: [...CONFIDENCE_LEVELS],
          description:
            "high = clearly legible, medium = legible but some doubt, low = hard to read or partly guessed.",
        },
      },
      required: ["value", "confidence"],
    },
  ]),
);

export const extractionJsonSchema = {
  type: "object",
  properties: {
    is_cheque: {
      type: "boolean",
      description:
        "True only if the image shows an Iranian bank cheque (Sayad cheque).",
    },
    fields: {
      type: "object",
      properties: fieldProperties,
      required: CHEQUE_FIELDS.map((field) => field.key),
    },
    notes: {
      type: ["string", "null"],
      description:
        "Short remarks written in Persian (فارسی) about problems such as blur, crossed-out text, stamps covering text, or a mismatch between amount in digits and in words. Null if there is nothing to report.",
    },
  },
  required: ["is_cheque", "fields", "notes"],
};