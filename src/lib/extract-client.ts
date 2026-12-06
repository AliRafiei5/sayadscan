import type { ExtractApiResponse } from "./api-types";

function isApiResponse(value: unknown): value is ExtractApiResponse {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;

  if (body.ok === true) {
    return (
      typeof body.data === "object" &&
      body.data !== null &&
      typeof body.meta === "object" &&
      body.meta !== null
    );
  }
  return body.ok === false && typeof body.error === "string";
}

/**
 * Sends the (compressed) image to our API.
 * It never throws: every problem comes back as { ok: false, error }.
 */
export async function extractCheque(file: File): Promise<ExtractApiResponse> {
  const formData = new FormData();
  formData.append("image", file);

  let response: Response;
  try {
    response = await fetch("/api/extract", { method: "POST", body: formData });
  } catch {
    return {
      ok: false,
      error: "ارتباط با سرور برقرار نشد؛ اینترنت خود را بررسی کنید.",
    };
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // The answer was not JSON (for example a platform error page).
  }

  if (isApiResponse(body)) return body;

  if (response.status === 413) {
    return { ok: false, error: "حجم تصویر برای ارسال زیاد است." };
  }
  if (response.status === 504) {
    return {
      ok: false,
      error: "پردازش بیش از حد طول کشید؛ چند لحظه بعد دوباره تلاش کنید.",
    };
  }
  return {
    ok: false,
    error: `پاسخ نامعتبر از سرور دریافت شد (کد ${response.status}).`,
  };
}