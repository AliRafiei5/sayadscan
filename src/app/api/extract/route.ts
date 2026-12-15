import { NextResponse } from "next/server";
import type { RateLimitInfo } from "@/lib/api-types";
import { ExtractionError, extractChequeFromImage } from "@/lib/gemini";

// Node.js is the default runtime, so no `runtime` export is needed
// (and it is not allowed when Cache Components is enabled).
// Must be a plain number (Next.js reads it from the file). Keep it above
// TOTAL_BUDGET_MS in src/lib/gemini.ts. Vercel Hobby allows up to 300 seconds.
export const maxDuration = 120; // seconds

const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
];

// Vercel rejects request bodies above 4.5 MB, so we stay below that.
const MAX_BYTES = 4 * 1024 * 1024;

function errorResponse(
  message: string,
  status: number,
  rateLimit?: RateLimitInfo,
) {
  return NextResponse.json(
    { ok: false, error: message, ...(rateLimit ? { rateLimit } : {}) },
    { status },
  );
}

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return errorResponse("درخواست باید از نوع multipart/form-data باشد.", 400);
  }

  const file = formData.get("image");

  if (!(file instanceof File)) {
    return errorResponse("فایل تصویر با نام «image» ارسال نشده است.", 400);
  }
  if (!ALLOWED_TYPES.includes(file.type)) {
    return errorResponse("فقط تصویر JPG، PNG، WEBP یا HEIC پذیرفته می‌شود.", 415);
  }
  if (file.size > MAX_BYTES) {
    return errorResponse("حجم تصویر باید کمتر از ۴ مگابایت باشد.", 413);
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  try {
    const { data, meta } = await extractChequeFromImage({
      mimeType: file.type,
      base64: buffer.toString("base64"),
    });
    return NextResponse.json({ ok: true, data, meta });
  } catch (err) {
    if (err instanceof ExtractionError) {
      return errorResponse(err.message, err.status, err.rateLimit);
    }
    console.error("Unexpected error in /api/extract:", err);
    return errorResponse("خطای داخلی سرور.", 500);
  }
}